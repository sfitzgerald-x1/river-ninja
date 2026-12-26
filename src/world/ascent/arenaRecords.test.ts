// THE ARENAS' SIDE RECORDS ON THE STRETCHED JOURNEY (Sol on #481, finding 4) and THE ARENA RULES RUN THERE: `arenasOf` moves with
// the level; the arena validator runs on the journey (it only ever ran on today's layout: `validateAscent`); and no check of it, nor
// a stage of the whole-map order, passes by testing nothing — each is mutated here and must fail.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { longForm } from '../journey/mode';
import { NORTH_LIFT } from '../northLift';
import { dzOf, JOURNEY_STRETCH, STRETCH_OF } from '../stretch';
import { type ArenaInfo, arenasOf, keepArenas } from './arenaKit';
import { beyondSeal, chainOfLevel, CLOSURE_OPTS, keepChain, probesAtSeal } from './closure';
import { buildJourney } from './journey';
import { arenaProblems, ascentOrder, deadEndCells, type OrderPoint, type OrderStage } from './validate';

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
        // (the new valley's lift: his floor goes up with the ground north of its line)
        const up = NORTH_LIFT.on && q.entry[1] >= NORTH_LIFT.z ? NORTH_LIFT.dy : 0;
        expect(q).toEqual({
          ...p,
          floorY: p.floorY + up,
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
      expect(B[3].floorY - A[3].floorY).toBe(NORTH_LIFT.on ? NORTH_LIFT.dy : 0);
      // (the boxes the Shogun's fight reads went up with the ground too: his spawn stands on the record's floor, inside his court)
      const hall = b.forts.find((g) => g.id === B[3].fortId)!, boss = b.spawns.enemies.find((e) => e.id === hall.bossSpawnId)!;
      expect(Math.abs(boss.pos.y - B[3].floorY)).toBeLessThan(0.1);
      expect(new PhysicsWorld(b).groundHeight(boss.pos.x, boss.pos.z, boss.pos.y + 0.5).y).toBeCloseTo(boss.pos.y, 1);
      for (const c of [hall.courtyard, hall.bounds]) expect(boss.pos.y + 0.5 > c.min.y && boss.pos.y + 0.5 < c.max.y).toBe(true);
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

  // KNOWN, OPEN (seed 100 only; on main too, the same with the stretch off): with every seal shut and no Phase, the route pinned
  // here gets past the Hollow Ronin's seal. Done once by the real player on main (the gatehouse hop about 1 try in 21,000, using
  // the air spin's lift); not yet done with the air-spin change. Players get seed 1, which passes this check. Fix: the outside
  // ledge (World Terrain) and the gatehouse's top stop being places to stand.
  // (Since #523 the gatehouse's top is a slide-off coping, and nobody stands there: 0 of 12,000 aimed tries of the real player get from it to the
  //  ledge or past the seal, seed 100. This search does not know the flag yet and hops on from the coping as from the old roof, over the same ledge.
  //  Until it does, the way stays pinned here as the search finds it.)
  // (Pinned as far as the hop that passes the seal's line; beyond it the way back round to the seal is not a finding.)
  // `hops`: EVERY place on the near side, reached without leaving it, with a legal hop over the seal's line — not only the first
  // found (Sol on #481: a second way to the same landing hid behind the first). All of them, exactly: how many, a fingerprint of the
  // whole list, and its patches for the reader.
  // (Recorded again on 2026-12-23. #503 closed the ledge outside his fort after the record was last set: its stones shed the player, but this search still stands on them, so the
  //  way goes over them now, and the hops from the ledge and from the low ground north of his court are gone. Main e3fa52fe had the 1396; with the bamboo valley, #520, the bank
  //  east of the river is out of the list too. The valley comes with the stretch: `stretchOff` is without either.)
  type Hops = { n: number; print: string; patches: { n: number; x: [number, number]; z: [number, number]; y: [number, number] }[] };
  const KNOWN_WAY: Record<number, { past: number; route: [number, number, number, string | null][]; hops: Hops; stretchOff: Hops }> = {
    100: {
      past: 3,
      route: [
        [5.5, 35.2, 274.5, null], [13.5, 39.2, 288.5, null], [7.5, 42.6, 311.5, 'rock 1461'], [11.5, 42.5, 337.5, null], [13.5, 43.2, 362.5, null], [15.5, 44.0, 387.5, null],
        [9.5, 46.9, 408.5, null], [0.5, 48.5, 420.5, null], [-2.5, 75.5, 420.5, 'rock 1478'], [17.5, 63.0, 450.5, 'run-rock 1780'], [8.5, 64.5, 472.5, null], [32.5, 65.1, 469.5, null],
        [44.5, 64.6, 489.5, 'gatehouse-coping 16'], [62.5, 63.0, 469.5, null], [65.5, 65.3, 469.5, null], [66.5, 67.1, 454.5, null], [62.5, 68.2, 450.5, null],
        [70.5, 74.0, 471.5, 'ledge-cap 25'], [70.0, 73.8, 499.0, 'ledge-cap 56'], [70.0, 74.9, 525.0, 'ledge-cap 848'], [80.5, 61.5, 559.5, null],
      ],
      hops: {
        n: 892,
        print: '04da14573d8349d9',
        patches: [
          { n: 52, x: [67.5, 70.5], z: [509, 535.5], y: [73.3, 77.9] }, // the stones that close the ledge outside his fort, and the hill over them
          { n: 609, x: [-20.5, 33.5], z: [524.5, 543.5], y: [62.1, 67] }, // the bank west of the seal
          { n: 4, x: [69.5, 70.5], z: [536.5, 537.5], y: [77.9, 77.9] },
          { n: 48, x: [34.5, 41.5], z: [538.5, 543.5], y: [64, 64] }, // the seal's own lintel
          { n: 2, x: [47.5, 47.5], z: [538.5, 539.5], y: [64, 64.1] },
          { n: 42, x: [53.5, 72.5], z: [538.5, 540.5], y: [81.2, 83] },
          { n: 105, x: [74.5, 111.5], z: [538.5, 543.5], y: [61.2, 64.5] }, // the river above the fall
          { n: 12, x: [-25.1, -21.5], z: [541.5, 543.9], y: [68.8, 70.1] },
          { n: 18, x: [43.5, 51.5], z: [541.5, 543.5], y: [67.1, 68.1] },
        ],
      },
      stretchOff: {
        n: 1396,
        print: '674ac8d4789fa1ea',
        patches: [
          { n: 52, x: [67.5, 70.5], z: [509, 535.5], y: [73.3, 77.9] }, // the stones that close the ledge outside his fort, and the hill over them
          { n: 609, x: [-20.5, 33.5], z: [524.5, 543.5], y: [62.1, 67] }, // the bank west of the seal
          { n: 533, x: [87.5, 127.5], z: [526.5, 543.5], y: [63, 72.9] }, // the bank east of the river
          { n: 4, x: [69.5, 70.5], z: [536.5, 537.5], y: [77.9, 77.9] },
          { n: 48, x: [34.5, 41.5], z: [538.5, 543.5], y: [64, 64] }, // the seal's own lintel
          { n: 2, x: [47.5, 47.5], z: [538.5, 539.5], y: [64, 64.1] },
          { n: 42, x: [53.5, 72.5], z: [538.5, 540.5], y: [81.2, 83] },
          { n: 76, x: [74.5, 86.5], z: [538.5, 543.5], y: [61.2, 62.8] }, // the river above the fall
          { n: 12, x: [-25.1, -21.5], z: [541.5, 543.9], y: [68.8, 70.1] },
          { n: 18, x: [43.5, 51.5], z: [541.5, 543.5], y: [67.1, 68.1] },
        ],
      },
    },
  };
  // KNOWN, AND LEFT (the captain, 2026-12-26: only seed 1 is played). On these seeds the touch search gets past the King's shut seal in ONE place, over the top of the wall by his
  // court, which sheds him, and up the cliff behind it. On seed 1 it finds no way, and there the real player is played at that very wall: kingWall.test.ts, 0 of 3,840. The search
  // is not on main, so this row cannot look for other ways by itself; it holds the place: any change to the solids round it, or round the seal, asks for the search again.
  const KNOWN_TOUCH: Record<number, { past: number; over: string; at: [number, number]; r: number; near: string }> = {
    2: { past: 1, over: '(23.5, 16.3, -80.5) king-wall, up to (27.5, 21.0, -65.5)', at: [24, -71], r: 25, near: 'b83a29ca3ad3d9ed:88' },
    3: { past: 1, over: '(23.5, 16.3, -67.5) king-wall, up to (20.5, 21.1, -62.5)', at: [24, -71], r: 25, near: 'dda59d896ea7c5e4:92' },
  };
  /** FNV-1a over the whole list, in its own order (z, x, y) */
  const print = (ways: OrderPoint[]) => {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const w of ways) for (const c of `${w.x},${w.y.toFixed(2)},${w.z},${w.on ?? ''};`) { h1 = Math.imul(h1 ^ c.charCodeAt(0), 16777619) >>> 0; h2 = Math.imul(h2 ^ c.charCodeAt(0), 2246822519) >>> 0; }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  // JUDGED WITHOUT THE TOPS THAT SHED HIM (the mechanics lead, 23 December: `CLOSURE_OPTS.slideTops` 'none'), this seal on these grounds only. By default this
  // search stands on such tops, and with the sakura maze it hops from wall to wall of it past the King's shut seal; nobody can stand there. The option does
  // not count a TOUCH of such a top, so beside it stands, for the very solids fingerprinted here: `run`, the newer search, which does, with nothing past the
  // seal; and World Terrain's real player, 0 of 13,408 tries from such a touch.
  // THIS COMES OUT, WITH THE OPTION, WHEN THE NEWER SEARCH IS ON MAIN.
  const TOUCHED: Record<number, { past: number; run: string; near: string; r?: number }[]> = {
    1: [
      { past: 1, run: 'cee0f40e, moat and campfire on, 55ae844f (seed 1: 21,272 places, 385 tops touched, 0 past the seal; the control gets past); again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 1: 24,911 places, 410 tops touched, 0 past the seal; the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: '5230628653f091e3:101' /* #816 TOR_NO_CRAWL: rock #35 can no longer be crawled up, 0 places added, 0 past seal 1 */ },
      { past: 3, r: 60, run: 'cee0f40e on 7536113b (seed 1: 99,299 places, 1,156 tops touched, 0 past seal 3; standControl pastAll=58,483); Movement Audit with Watch standing on 5700bfb15 (0/20,000 west/east, 20.13 m / 24.68 m margin) & 570e98f8 (0/24,861 + 0/5,000 waterfall cleft, 3.99 m margin); again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 1: 99,257 places, 1,121 tops touched, 0 past the seal; the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: '38e52747d14a1463:360' },
    ],
    2: [
      { past: 1, run: 'cee0f40e, moat and campfire on, 55ae844f (seed 2: 21,436 places, 371 tops touched, 0 past the seal; the control gets past); again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 2: 62,468 places, 890 tops touched, past the seal in one place, over the King’s wall by his court (KNOWN_TOUCH); the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: 'a46e182538883f35:104' },
      { past: 3, r: 60, run: 'cee0f40e on 7536113b (seed 2: 99,402 places, 1,139 tops touched, 0 past seal 3; standControl pastAll=58,490); Movement Audit with Watch standing on 5700bfb15 & 570e98f8; again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 2: 99,355 places, 1,103 tops touched, 0 past the seal; the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: 'fc1dc87d7a078bdf:356' },
    ],
    3: [
      { past: 1, run: 'cee0f40e, moat and campfire on, 55ae844f (seed 3: 21,267 places, 374 tops touched, 0 past the seal; the control gets past); again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 3: 62,772 places, 892 tops touched, past the seal in one place, over the King’s wall by his court (KNOWN_TOUCH); the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: '4a854af5090bc915:100' },
      { past: 3, r: 60, run: 'cee0f40e on 7536113b (seed 3: 99,376 places, 1,141 tops touched, 0 past seal 3; standControl pastAll=58,500); Movement Audit with Watch standing on 5700bfb15 & 570e98f8; again with the solid torii and lanterns, the search of cee0f40e on this level, 2026-12-26 (seed 3: 99,320 places, 1,106 tops touched, 0 past the seal; the control, the King’s seal lowered to 3 m, gets past); on seed 1 the real player over the torii 0 of 4,100 and 0 of 1,920 (toriiGates.test.ts), out of the Ronin’s shut court 0 of 3,280 (lanternGates.test.ts)', near: 'a017284f003874ae:360' },
    ],
  };
  /** every solid within `r` m (plan) of the seal: its box, its shape and what a player can do on it; no ids, they change with other pieces */
  const nearSeal = (l: Level, past: number, r = 30): string => {
    const S = l.forts.find((f) => f.id === past)!.seal!.at(-1)!;
    const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, a0 - b1, b0 - a1);
    const list = l.solids.filter(({ box: b }) => Math.hypot(gap(b.min.x, b.max.x, S.min.x, S.max.x), gap(b.min.z, b.max.z, S.min.z, S.max.z)) <= r)
      .map(({ box: b, shape, slideTop, climbable }) => JSON.stringify([[b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => Math.round(v * 100) / 100), shape ?? 'box', !!slideTop, !!climbable])).sort();
    let h = 0xcbf29ce484222325n;
    for (const c of list.join('|')) h = ((h ^ BigInt(c.charCodeAt(0))) * 0x100000001b3n) & 0xffffffffffffffffn;
    return `${h.toString(16)}:${list.length}`;
  };
  /** the same print for the solids within `r` m of a place */
  const nearPlace = (l: Level, [x, z]: [number, number], r: number): string => nearSeal({ ...l, forts: [{ id: -1, seal: [{ min: { x, y: 0, z }, max: { x, y: 0, z } }] }] as unknown as Level['forts'] }, -1, r);
  /** takes the seals judged without those tops out of the default search's findings, once each has been judged */
  const withoutTouched = (seed: number, l: Level, o: ReturnType<typeof ascentOrder>): ReturnType<typeof ascentOrder> => {
    const ks = TOUCHED[seed];
    if (!ks?.length) return o;
    for (const K of ks) {
      const r = K.r ?? 30;
      expect(nearSeal(l, K.past, r), `seed ${seed}: the solids within ${r} m of seal ${K.past} have changed: run the touch search (${K.run}) on this level again, and enter the new fingerprint only if it finds nothing past the seal`).toBe(K.near);
    }
    const W = KNOWN_TOUCH[seed];
    if (W) expect(nearPlace(l, W.at, W.r), `seed ${seed}: the solids round the known way past seal ${W.past}, ${W.over}, have changed: run the touch search on this level again`).toBe(W.near);
    const was = CLOSURE_OPTS.slideTops;
    let strict: ReturnType<typeof ascentOrder>;
    CLOSURE_OPTS.slideTops = 'none';
    try { strict = ascentOrder(l, []); } finally { CLOSURE_OPTS.slideTops = was; }
    let out = o;
    for (const K of ks) {
      const st = strict.stages.find((s) => s.past === K.past)!;
      expect(st.reached, `seed ${seed}: past seal ${K.past} without the tops that shed him`).toBeNull();
      expect(st.surfaces).toBeGreaterThan(1000);
      // (the other seals stay with the default search, the stricter one)
      out = { ...out, problems: out.problems.filter((p) => !p.includes(`reaches past seal ${K.past} `)), stages: out.stages.map((s) => (s.past === K.past ? st : s)) };
    }
    return out;
  };
  const wayOver = (s: OrderStage) => s.route.slice(0, s.crosses + 1).map((q) => [r1(q.x), r1(q.y), r1(q.z), q.on]);
  /** the known way, exactly: its seal, its route to the crossing, every hop over the line, and no other failure */
  const isKnown = (seed: number, o: ReturnType<typeof ascentOrder>, stretch = true) => {
    const K = KNOWN_WAY[seed], H = stretch ? K?.hops : K?.stretchOff;
    expect(o.stages.filter((s) => s.reached).map((s) => s.past), `seed ${seed}: the seals got past`).toEqual(K ? [K.past] : []);
    expect(o.problems.length, o.problems.join('\n')).toBe(K ? 1 : 0);
    if (!K || !H) return;
    const st = o.stages.find((s) => s.past === K.past)!;
    console.log(`HOPS seed ${seed}: ${st.ways.length}, print ${print(st.ways)}; ${JSON.stringify(st.patches)}`);
    expect(wayOver(st)).toEqual(K.route);
    expect(st.patches).toEqual(H.patches);
    expect({ n: st.ways.length, print: print(st.ways) }).toEqual({ n: H.n, print: H.print });
  };

  for (const seed of SEEDS)
    it(`THE WHOLE-MAP ORDER JUDGES ALL THREE SEALS (seed ${seed}): nothing past one without passing it`, T, () => {
    const l = buildJourney(seed);
    const o = withoutTouched(seed, l, ascentOrder(l));
    console.log(`ORDER ${o.stages.map((s) => `${s.from} → seal ${s.past}: ${s.surfaces} surfaces`).join('; ')}`);
    isKnown(seed, o);
    expect(o.stages.map((s) => s.past)).toEqual([1, 2, 3]);
    // EACH STAGE'S KIT: the powers of the bosses already beaten, and no other (no Phase before the Ronin's seal is open)
    expect(o.stages.map((s) => s.kit)).toEqual([[], ['berserk'], ['berserk', 'fire']]);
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

  if (SEEDS.some((q) => KNOWN_WAY[q]))
    it('the known way past a seal is main’s: the same with the stretch off (seed 100)', T, () => {
      isKnown(100, ascentOrder(unstretched(100)), false);
    });

  it('a power counts only where he can have it: Phase takes him past the Ronin’s seal, and no stage before it grants Phase (seed 3)', T, () => {
    const l = buildJourney(3);
    const own = withoutTouched(3, l, ascentOrder(l));
    expect(own.problems).toEqual([]);
    // the same level, the same stage, for a player who holds Phase: past the seal, and that IS a failure
    const with_ = ascentOrder(l, ['phase']);
    expect(with_.stages[2].kit).toEqual(['berserk', 'fire', 'phase']);
    expect(with_.stages[2].reached).not.toBeNull();
    expect(with_.problems.join('\n')).toMatch(/with berserk and fire and phase, the reach closure reaches past seal 3 .* at hop \d+, .*the whole way, \d+ hops: /);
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
