// A question that fits in one grid square takes a short path (no marks, no sort). Every answer here is compared with a
// brute-force reference that knows nothing of the grid: the same solids, in the order of their first filing, then the
// dynamic ones in list order.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3, Rng, type Box3 } from './math';
import { PhysicsWorld, solidOverlaps } from './physics';
import { terrainFromFn } from './terrain';

/** The grid's square (physics.ts CELL), used here only to place things and to count what the questions covered. */
const SQUARE = 4;
const EPS = 0.001;

const level = (solids: Solid[]): Level =>
  ({ name: 't', terrain: terrainFromFn(-40, -40, 4, 21, 21, () => 0), solids: solids.slice(), zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, enemies: [] }, bounds: box3(-40, -10, -40, 40, 40, 40) }) as unknown as Level;

const solid = (id: number, box: Box3, round = false): Solid => ({ id, box, material: 'stone', ...(round ? { shape: 'cylinder' as const } : {}) });

/** The reference: `filed` in filing order (an object filed again counts at its first place), then `dynamic`. */
function overlapping(filed: readonly Solid[], dynamic: readonly Solid[], b: Box3): Solid[] {
  const out: Solid[] = [];
  for (const s of new Set(filed)) if (solidOverlaps(s, b)) out.push(s);
  for (const s of dynamic) if (solidOverlaps(s, b)) out.push(s);
  return out;
}

const ids = (list: readonly Solid[]): string => `[${list.map((s) => s.id).join(' ')}]`;

/** '' when groundHeight agrees with the reference, else what differs. The ground is flat at 0. */
function groundDiffers(w: PhysicsWorld, filed: readonly Solid[], dynamic: readonly Solid[], x: number, z: number, fromY: number): string {
  let y = 0;
  let on: Solid | null = null;
  for (const s of overlapping(filed, dynamic, box3(x - 0.01, -1e6, z - 0.01, x + 0.01, fromY, z + 0.01)))
    if (s.box.max.y <= fromY + EPS && s.box.max.y > y) {
      y = s.box.max.y;
      on = s;
    }
  const g = w.groundHeight(x, z, fromY);
  return g.y === y && g.solid === on ? '' : `groundHeight(${x}, ${z}, ${fromY}): ${g.y} on ${g.solid?.id}, expected ${y} on ${on?.id}`;
}

/** '' when querySolids, isFree and groundHeight (at the box's centre, from its top) all agree with the reference. */
function differs(w: PhysicsWorld, filed: readonly Solid[], dynamic: readonly Solid[], b: Box3): string {
  const want = overlapping(filed, dynamic, b);
  const got = w.querySolids(b);
  if (got.length !== want.length || got.some((s, i) => s !== want[i])) return `querySolids(${JSON.stringify(b)}): ${ids(got)}, expected ${ids(want)}`;
  const free = want.length === 0 && b.min.y >= -EPS;
  if (w.isFree(b) !== free) return `isFree(${JSON.stringify(b)}): expected ${free}`;
  return groundDiffers(w, filed, dynamic, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, b.max.y);
}

const oneSquare = (b: Box3): boolean =>
  Math.floor(b.min.x / SQUARE) === Math.floor(b.max.x / SQUARE) && Math.floor(b.min.z / SQUARE) === Math.floor(b.max.z / SQUARE);

/** A box or cylinder up to 3.9 m wide (so in one, two or four squares) with its corner in ±6 m. Tops come in half metres:
 *  many are level, and then groundHeight's answer depends on the order. */
function randomSolid(rng: Rng, id: number): Solid {
  const x = rng.range(-6, 6);
  const z = rng.range(-6, 6);
  const top = rng.int(1, 8) / 2;
  return solid(id, box3(x, top - rng.range(0.3, 3), z, x + rng.range(0.3, 3.9), top, z + rng.range(0.3, 3.9)), rng.chance(0.35));
}

/** A question 2 cm to 6 m wide; half of them under 1 m, so that many fit in one square. */
function randomQuestion(rng: Rng): Box3 {
  const widest = rng.chance(0.5) ? 1 : 6;
  const w = rng.range(0.02, widest);
  const d = rng.range(0.02, widest);
  const x = rng.range(-9, 9) - w / 2;
  const y = rng.range(-0.3, 5);
  const z = rng.range(-9, 9) - d / 2;
  return box3(x, y, z, x + w, y + rng.range(0.02, 2.5), z + d);
}

describe('a question within one grid square', () => {
  it('crowded squares: 20,000 random questions answer as the reference, in order', () => {
    const rng = new Rng(41);
    const solids = Array.from({ length: 90 }, (_, i) => randomSolid(rng, i));
    const w = new PhysicsWorld(level(solids));
    let inOne = 0;
    let ordered = 0; // one square and at least two hits: the order can be wrong
    let free = 0;
    for (let i = 0; i < 20_000; i++) {
      const b = randomQuestion(rng);
      const bad = differs(w, solids, [], b);
      if (bad) expect.fail(`question ${i}: ${bad}`);
      if (!oneSquare(b)) continue;
      inOne++;
      const n = overlapping(solids, [], b).length;
      if (n > 1) ordered++;
      if (n === 0) free++;
    }
    // the questions did reach the short path, with and without hits, and the long one
    expect(inOne).toBeGreaterThan(4000);
    expect(inOne).toBeLessThan(16_000);
    expect(ordered).toBeGreaterThan(500);
    expect(free).toBeGreaterThan(500);
  });

  it('on the edge of a square: ending, beginning, straddling by a hair, exactly one square wide', () => {
    const rng = new Rng(42);
    const edges = [-8, -4, 0, 4, 8];
    const hair = 1e-9;
    // spans round an edge e, as offsets [from, to]: used for the solids and for the questions
    const spans: [number, number][] = [
      [-1, 0], [0, 1], [-1, hair], [-hair, 1], [-1, 0.01], [-0.01, 1], [-0.01, 0.01], [0, SQUARE], [-SQUARE, 0], [-SQUARE / 2, SQUARE / 2],
    ];
    const solids: Solid[] = [];
    for (const ex of edges)
      for (const ez of edges)
        for (let k = 0; k < 4; k++) {
          const [xa, xb] = rng.pick(spans);
          const [za, zb] = rng.pick(spans);
          solids.push(solid(solids.length, box3(ex + xa, 0, ez + za, ex + xb, rng.int(1, 4), ez + zb), k === 3));
        }
    // every edge also has a plain box on either side of it, touching it and nothing more
    for (const e of edges)
      for (const [a, c] of [[-1, 0], [0, 1]]) {
        solids.push(solid(solids.length, box3(e + a, 0, -10, e + c, 5, 10)));
        solids.push(solid(solids.length, box3(-10, 0, e + a, 10, 6, e + c)));
      }
    // filed in no spatial order
    for (let i = solids.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [solids[i], solids[j]] = [solids[j], solids[i]];
    }
    const w = new PhysicsWorld(level(solids));
    for (const ex of edges)
      for (const ez of edges) {
        for (const [xa, xb] of spans)
          for (const [za, zb] of spans) {
            const bad = differs(w, solids, [], box3(ex + xa, 0.5, ez + za, ex + xb, 2.5, ez + zb));
            if (bad) expect.fail(bad);
          }
        // the 2 cm ground probe ending on, beginning on and straddling the edge
        for (const dx of [-0.01, -0.01 + hair, 0, 0.01 - hair, 0.01])
          for (const dz of [-0.01, -0.01 + hair, 0, 0.01 - hair, 0.01]) {
            const bad = groundDiffers(w, solids, [], ex + dx, ez + dz, 10);
            if (bad) expect.fail(bad);
          }
      }
    // by hand: one hair over the edge reaches the box beyond it, ending on the edge does not
    const near = solid(1, box3(3, 0, 1, 4, 1, 2));
    const far = solid(2, box3(4, 0, 1, 5, 1, 2));
    const two = new PhysicsWorld(level([near, far]));
    expect(ids(two.querySolids(box3(3.5, 0.2, 1.2, 4, 0.8, 1.8)))).toBe('[1]');
    expect(ids(two.querySolids(box3(3.5, 0.2, 1.2, 4 + hair, 0.8, 1.8)))).toBe('[1 2]');
    expect(ids(two.querySolids(box3(4 - hair, 0.2, 1.2, 4.5, 0.8, 1.8)))).toBe('[1 2]');
    expect(ids(two.querySolids(box3(4, 0.2, 1.2, 4.5, 0.8, 1.8)))).toBe('[2]');
  });

  it('solids added late come last, from the next question on', () => {
    const rng = new Rng(43);
    const filed = Array.from({ length: 30 }, (_, i) => randomSolid(rng, i));
    const w = new PhysicsWorld(level(filed));
    for (let i = 30; i < 90; i++) {
      const s = randomSolid(rng, i);
      const x = (s.box.min.x + s.box.max.x) / 2;
      const z = (s.box.min.z + s.box.max.z) / 2;
      const inside = box3(x - 0.01, s.box.min.y, z - 0.01, x + 0.01, s.box.max.y, z + 0.01);
      expect(w.querySolids(inside)).not.toContain(s);
      w.addSolid(s);
      filed.push(s);
      expect(w.querySolids(inside).at(-1)).toBe(s);
      for (let k = 0; k < 40; k++) {
        const bad = differs(w, filed, [], k === 0 ? inside : randomQuestion(rng));
        if (bad) expect.fail(`after solid ${i}: ${bad}`);
      }
    }
    // into a square that held nothing
    const lone = solid(90, box3(21, 0, 21, 22, 1, 22));
    const there = box3(21.2, 0.2, 21.2, 21.8, 0.8, 21.8);
    expect(w.isFree(there)).toBe(true);
    w.addSolid(lone);
    filed.push(lone);
    expect(w.isFree(there)).toBe(false);
    expect(differs(w, filed, [], there)).toBe('');
  });

  describe('the same solid filed again: one hit, at its first place', () => {
    const three = (): Solid[] => [0, 1, 2].map((i) => solid(i, box3(1, 0, 1, 3, 1, 3)));
    const q = box3(1.5, 0.2, 1.5, 2.5, 0.8, 2.5); // in one square, touching all three

    it('by addSolid', () => {
      const [a, b, c] = three();
      const w = new PhysicsWorld(level([a, b, c]));
      expect(ids(w.querySolids(q))).toBe('[0 1 2]');
      w.addSolid(a);
      expect(ids(w.querySolids(q))).toBe('[0 1 2]');
      expect(differs(w, [a, b, c, a], [], q)).toBe('');
      // a new solid afterwards does not bring the short path back
      const d = solid(3, box3(1, 0, 1, 3, 1, 3));
      w.addSolid(d);
      expect(ids(w.querySolids(q))).toBe('[0 1 2 3]');
      expect(differs(w, [a, b, c, a, d], [], q)).toBe('');
    });

    it('by a level that lists it twice', () => {
      const [a, b, c] = three();
      const w = new PhysicsWorld(level([a, b, a, c]));
      expect(ids(w.querySolids(q))).toBe('[0 1 2]');
      expect(differs(w, [a, b, a, c], [], q)).toBe('');
    });

    it('put back in another square: once there, but still ahead of the solids filed after it', () => {
      const moved = solid(0, box3(1, 0, 1, 3, 1, 3));
      const later = solid(1, box3(9, 0, 1, 11, 1, 3));
      const w = new PhysicsWorld(level([moved, later]));
      moved.box = box3(9, 0, 1, 11, 1, 3);
      w.addSolid(moved);
      const there = box3(9.5, 0.2, 1.5, 10.5, 1.2, 2.5);
      expect(ids(w.querySolids(there))).toBe('[0 1]');
      expect(w.groundHeight(10, 2, 5).solid).toBe(moved); // level tops: the first filed wins
      expect(differs(w, [moved, later, moved], [], there)).toBe('');
    });

    it('in crowded squares, between questions', () => {
      const rng = new Rng(44);
      const filed = Array.from({ length: 60 }, (_, i) => randomSolid(rng, i));
      const w = new PhysicsWorld(level(filed));
      for (let i = 0; i < 20; i++) {
        const again = rng.pick(filed);
        w.addSolid(again);
        filed.push(again);
        for (let k = 0; k < 100; k++) {
          const bad = differs(w, filed, [], randomQuestion(rng));
          if (bad) expect.fail(`after filing ${again.id} again: ${bad}`);
        }
      }
    });
  });

  // (found by review: the key packs a square's two numbers into one, so far-apart squares can share it)
  describe('two squares of one solid that share a key: one hit all the same', () => {
    const FAR = 2 ** 40; // so far out that neighbouring squares round to the same key
    const cases: [name: string, first: Box3, other: Box3, q: Box3][] = [
      ['a small solid very far out', box3(FAR, 0, 1, FAR + 3, 1, 7), box3(FAR, 0, 1, FAR + 3, 1, 3), box3(FAR + 1, 0.2, 1.5, FAR + 2, 0.8, 2.5)],
      // its squares (0, 65536) and (1, 0) share a key; the question is an ordinary one near the origin
      ['a very long solid', box3(1, 0, 1, 7, 1, 65536 * SQUARE + 1), box3(5, 0, 1, 7, 1, 3), box3(5.5, 0.2, 1.5, 6.5, 0.8, 2.5)],
    ];
    for (const [name, first, other, q] of cases)
      it(name, () => {
        const a = solid(1, first);
        const b = solid(2, other);
        expect(oneSquare(q)).toBe(true);
        const listed = new PhysicsWorld(level([a, b]));
        expect(ids(listed.querySolids(q))).toBe('[1 2]');
        expect(listed.isFree(q)).toBe(false);
        const late = new PhysicsWorld(level([b]));
        expect(ids(late.querySolids(q))).toBe('[2]');
        late.addSolid(a);
        expect(ids(late.querySolids(q))).toBe('[2 1]');
      });
  });

  it('dynamic solids follow the static ones, in list order, however the list changes', () => {
    const rng = new Rng(45);
    const filed = Array.from({ length: 40 }, (_, i) => randomSolid(rng, i));
    const w = new PhysicsWorld(level(filed));
    // `here` lies in one square that holds no static solid; `away` is a gate in another square
    const here = box3(17.5, 0.2, 17.5, 18.5, 0.8, 18.5);
    const g1 = solid(101, box3(17, 0, 17, 19, 1, 19));
    const g2 = solid(102, box3(16, 0, 16, 23, 1, 20)); // over the square's edge
    const away = solid(103, box3(25, 0, 25, 27, 1, 27));
    // eight more that stand among the static solids, listed with their ids falling
    const crowd = Array.from({ length: 8 }, (_, i) => randomSolid(rng, 120 - i));
    const lists: [list: Solid[], hits: string][] = [
      [[], '[]'],
      [[g2, g1, away, ...crowd], '[102 101]'],
      [[away, ...crowd], '[]'],
      [[], '[]'],
      [[g1, g2], '[101 102]'],
      [[], '[]'],
      [[...crowd, g1], '[101]'],
    ];
    for (const [list, hits] of lists) {
      w.setDynamicSolids(list);
      expect(ids(w.querySolids(here))).toBe(hits);
      expect(w.isFree(here)).toBe(hits === '[]');
      expect(w.groundHeight(18, 18, 5).y).toBe(hits === '[]' ? 0 : 1);
      expect(differs(w, filed, list, here)).toBe('');
      for (let k = 0; k < 300; k++) {
        const bad = differs(w, filed, list, randomQuestion(rng));
        if (bad) expect.fail(`dynamic ${ids(list)}: ${bad}`);
      }
    }
  });
});
