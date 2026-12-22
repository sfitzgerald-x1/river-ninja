// THE ARENAS' SIDE RECORDS ON THE STRETCHED JOURNEY (Sol on #481, finding 4) and THE ARENA RULES RUN THERE: `arenasOf` moves with
// the level; the arena validator runs on the journey (it only ever ran on today's layout: `validateAscent`); and no check of it, nor
// a stage of the whole-map order, passes by testing nothing — each is mutated here and must fail.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { longForm } from '../journey/mode';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF } from '../stretch';
import { type ArenaInfo, arenasOf, keepArenas } from './arenaKit';
import { beyondSeal, chainOfLevel, keepChain, probesAtSeal } from './closure';
import { buildJourney } from './journey';
import { arenaProblems, ascentOrder, deadEndCells } from './validate';

// (CI-sized by default: seeds 1–3; the 12 seeds in the long form, JOURNEY_LONG=1 — over 19 minutes on a loaded machine)
const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const problems = (l: Level) => arenaProblems(l, new PhysicsWorld(l));
function unstretched(seed: number): Level {
  JOURNEY_STRETCH.on = false;
  try {
    return buildJourney(seed);
  } finally {
    JOURNEY_STRETCH.on = true;
  }
}
/** the level under other arena records (a copy: its own records are not touched; the by-key entry put back) */
function under<R>(l: Level, edit: (a: ArenaInfo) => ArenaInfo, f: (m: Level) => R): R {
  const own = arenasOf(l);
  const m = { ...l };
  keepArenas(m, own.map((a) => edit(structuredClone(a))));
  try {
    return f(m);
  } finally {
    keepArenas(l, own);
  }
}
/**
 * KNOWN FAILURES, OPEN, PINNED EXACTLY (the lead's ruling 1 on 8e7f45fe; the follow-up branch: `rn/world-ronin-shrine-arena`): the
 * Hollow Ronin's shrine on the journey fails two arena rules, on main as here — found when the arena rules first ran on the journey.
 * They are the level's, not the stretch's: identical with it off and on, and the same on all 12 seeds (his decks' ids start at
 * another number per seed; which decks and which cells do not change). Nobody grows or shrinks this list unnoticed.
 *  - 9 of his 14 listed decks are not boss-usable (≥ 2 × 2 m, 3 m headroom): his first deck's id + the offset, by tag;
 *  - 12 of 561 standable cells of his court are dead ends (every open way within one 90° sector), by position in the UNSTRETCHED z.
 */
const A3_DECKS: [number, string][] = [[0, 'ronin-stair'], [1, 'ronin-stair'], [3, 'ronin-stair'], [4, 'ronin-stair'], [5, 'ronin-stair'], [6, 'ronin-terrace'], [7, 'ronin-stair'], [8, 'ronin-rock'], [9, 'ronin-rock']];
const A3_FIRST: Record<number, number> = { 1: 1971, 2: 1958, 3: 1962, 5: 1979, 7: 1972, 10: 2014, 13: 1963, 20: 2007, 22: 1990, 42: 1968, 100: 1984, 1000: 1969 };
const A3_CELLS: [number, number][] = [[33.5, 518.5], [33.5, 519.5], [34.5, 518.5], [34.5, 519.5], [35.5, 518.5], [35.5, 519.5], [56.5, 518.5], [57.5, 518.5], [57.5, 519.5], [58.5, 518.5], [58.5, 519.5], [59.5, 492.5]];

describe("the arenas' records on the stretched journey (Sol on #481)", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const a = unstretched(seed), b = buildJourney(seed);
      const cuts = STRETCH_OF.get(b)!.cuts;
      // SOL's ASSERTION: A4's entry is at his doors (z 835 → 935)
      expect(arenasOf(b).find((p) => p.stop === 'A4')!.entry).toEqual([0, 935]);
      // EVERY PLACE OF EVERY ARENA is the unstretched one moved by its own block's dz; nothing else changes
      const A = arenasOf(a), B = arenasOf(b);
      expect(B.map((p) => p.stop)).toEqual(['A1', 'A2', 'A3', 'A4']);
      B.forEach((q, i) => {
        const p = A[i], d = dzOf(cuts, p.entry[1]);
        const r = <R extends { z0: number; z1: number }>(x: R) => ({ ...x, z0: x.z0 + d, z1: x.z1 + d });
        expect(q).toEqual({
          ...p,
          entry: [p.entry[0], p.entry[1] + d],
          exit: p.exit ? [p.exit[0], p.exit[1] + d] : null,
          kickPairs: p.kickPairs.map((k) => ({ ...k, lane: r(k.lane) })),
          chargeLanes: p.chargeLanes.map((k) => ({ ...k, rect: r(k.rect) })),
          perimeter: p.perimeter.map(r),
          pad: r(p.pad!),
          seal: p.seal ? { min: { ...p.seal.min, z: p.seal.min.z + d }, max: { ...p.seal.max, z: p.seal.max.z + d } } : null,
        });
        // (the seal a fort holds is the fort's own box, not a copy)
        const f = b.forts.find((g) => g.id === q.fortId)!;
        if (q.seal) expect(f.seal).toContain(q.seal);
      });
      expect(dzOf(cuts, A[3].entry[1])).toBe(100);
      // THE ARENA RULES ON THE JOURNEY, stretched and not: the known A3 rows and no other
      for (const [name, l] of [['stretched', b], ['unstretched', a]] as const) {
        keepArenas(l, arenasOf(l));
        const p = problems(l);
        console.log(`ARENAS seed ${seed} ${name}: ${p.length} rows, ${p.filter((q) => !q.startsWith('arena A3')).length} outside A3`);
        expect(p.filter((q) => !q.startsWith('arena A3')), name).toEqual([]);
        // THE KNOWN A3 ROWS, exactly: which decks, which cells (moved by his block's dz), how many cells were tested
        const a3 = arenasOf(l).find((q) => q.stop === 'A3')!, f3 = l.forts.find((f) => f.id === 3)!;
        const bad = p.flatMap((q) => { const m = /deck (\d+) \(([^)]*)\) is not boss-usable/.exec(q); return m ? [[Number(m[1]), m[2]]] : []; });
        expect(bad, name).toEqual(A3_DECKS.map(([k, tag]) => [A3_FIRST[seed] + k, tag]));
        const dead = deadEndCells(f3, a3.floorY, new PhysicsWorld(l));
        const d3 = l === b ? dzOf(cuts, A[2].entry[1]) : 0;
        expect(dead.cells.map((q) => [q.x, q.z]), name).toEqual(A3_CELLS.map(([x, z]) => [x, z + d3]));
        expect([a3.decks.length, dead.tested], name).toEqual([14, 561]);
        // (and nothing else of his fails: the 9 deck rows and the one dead-end row)
        expect(p.length, name).toBe(A3_DECKS.length + 1);
      }
    });

  it('NOTHING PASSES ON EMPTY AIR: each record mutated, the validator fails (seed 1)', T, () => {
    const l = buildJourney(1);
    const back = (r: { x0: number; z0: number; x1: number; z1: number }) => ({ ...r, z0: r.z0 - 100, z1: r.z1 - 100 });
    const fails = (edit: (a: ArenaInfo) => ArenaInfo) => under(l, edit, problems).join('\n');
    // A4's record 100 m south of his hall (what #481 shipped)
    const a4 = fails((a) => (a.stop !== 'A4' ? a : { ...a, entry: [a.entry[0], a.entry[1] - 100], kickPairs: a.kickPairs.map((k) => ({ ...k, lane: back(k.lane) })) }));
    expect(a4).toMatch(/arena A4 .*entry \(0, 835\) is not at its gate/);
    expect(a4).toMatch(/arena A4 .*kick lane 0 .*lies outside its fort/);
    expect(a4).toMatch(/arena A4 .*kick pair at .*a side has no face \(0 of its 2 rays meet a solid\)/);
    // a perimeter wall the record names but nothing stands on (it read as 0 m tall, under the 4 m limit)
    const c = l.forts.find((f) => f.id === 2)!.courtyard;
    const [cx, cz] = [(c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2];
    const free = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0]].map(([dx, dz]) => [cx + dx, cz + dz]).find(([x, z]) => !l.solids.some((s) => x > s.box.min.x - 0.1 && x < s.box.max.x + 0.1 && z > s.box.min.z - 0.1 && z < s.box.max.z + 0.1))!;
    expect(fails((a) => (a.stop !== 'A2' ? a : { ...a, perimeter: [...a.perimeter, { x0: free[0] - 0.05, z0: free[1] - 0.05, x1: free[0] + 0.05, z1: free[1] + 0.05 }] }))).toMatch(/arena A2 .*no wall stands on the perimeter/);
    // a deck id no solid carries (it was dropped in silence)
    expect(fails((a) => (a.stop !== 'A2' ? a : { ...a, decks: [...a.decks, 987654] }))).toMatch(/arena A2 .*deck 987654 is not in the level/);
    // a floor height that is not the floor's
    expect(fails((a) => (a.stop !== 'A4' ? a : { ...a, floorY: a.floorY + 20 }))).toMatch(/arena A4 .*no floor at y/);
  });

  for (const seed of SEEDS)
    it(`THE WHOLE-MAP ORDER JUDGES ALL THREE SEALS (seed ${seed}): nothing past one without passing it`, T, () => {
    const l = buildJourney(seed);
    const o = ascentOrder(l);
    console.log(`ORDER ${o.stages.map((s) => `${s.from} → seal ${s.past}: ${s.surfaces} surfaces`).join('; ')}`);
    expect(o.problems).toEqual([]);
    expect(o.stages.map((s) => s.past)).toEqual([1, 2, 3]);
    for (const s of o.stages) expect(s.surfaces).toBeGreaterThan(1000);
    // THE PROBES past each seal start at it, stand on the ground, and go ON (away from the arena it closes)
    const ph = new PhysicsWorld(l);
    for (const f of l.forts.filter((q) => q.seal?.length)) {
      const S = f.seal![f.seal!.length - 1], pts = beyondSeal(S, l);
      console.log(`PROBES past fort ${f.id}'s seal (z ${S.min.z.toFixed(1)}…${S.max.z.toFixed(1)}): ${pts.length}, (${pts[0].x.toFixed(1)}, ${pts[0].y.toFixed(1)}, ${pts[0].z.toFixed(1)}) … (${pts[pts.length - 1].x.toFixed(1)}, ${pts[pts.length - 1].y.toFixed(1)}, ${pts[pts.length - 1].z.toFixed(1)})`);
      expect(probesAtSeal(S, pts), `fort ${f.id}`).toBe(true);
      expect(pts.length).toBe(20);
      expect(pts[pts.length - 1].z).toBeGreaterThan(S.max.z);
      for (const p of pts) expect(Math.abs(ph.groundHeight(p.x, p.z, p.y + 2).y - p.y), `fort ${f.id}'s probe (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`).toBeLessThan(6);
    }
  });

  it('a stage of the order that tests nothing is a failure (seed 1)', T, () => {
    const l = buildJourney(1);
    // AS IT RAN BEFORE: today's chain (a copy of the level no chain was kept for) and today's box over the journey: both are failures
    const chain = ascentOrder({ ...l }).problems.join('\n');
    expect(chain).toMatch(/the probes past seal 2 do not start at it/);
    expect(chain).toMatch(/the probes past seal 3 do not start at it \(0 probes\)/);
    const small = { ...l, bounds: { min: { ...l.bounds.min }, max: { ...l.bounds.max, z: 305 } } };
    keepChain(small, chainOfLevel(l));
    expect(ascentOrder(small).problems.join('\n')).toMatch(/from past seal 2 the reach closure never comes within 8 m of seal 3/);
  });
});
