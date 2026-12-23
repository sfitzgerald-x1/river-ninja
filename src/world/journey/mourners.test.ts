// THE MOURNERS' GRAVEYARD, THE PLACE ALONE (`mourners.ts`), on the finished journey with its switch on; against the same level with its ground only (`bare`), and with it off.
// Its numbers are written out here again, from the plan, so that a slip in the data fails.
// THE HOLLOW in the rock is World Terrain's: where it is missing, `lower` cuts it for these rows only (each of its rows as high as at
// x 110) and the job runs again on that ground; the call in `leg4.ts` is proved all the same, by the record it leaves.
// Seeds 1 – 3; JOURNEY_LONG=1: 1 – 12.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type DecorKind, type Level, type Solid } from '../../core/contract';
import { VALLEY_RECESS_OF } from '../valleyRecess';
import { emptyInput, scriptedInput } from '../../core/input';
import { forwardFromYaw, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { rig } from '../../mechanics/player/testkit';
import { battleProblems, onGround } from '../../mechanics/shared/battle';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { TREE_KINDS } from '../metrics';
import { capDrops, CHAINS, chainStep, realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { trunkVariantIndex } from '../trunks';
import { validateLevel } from '../validate';
import { FOREST_HUNT, inPolygon } from './forestHunt';
import { inMourners, MOURNERS, MOURNERS_OF, mournersAfterStretch, mournersOutline, type MournersPlace } from './mourners';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
/** the stones: x, z, height, the way each faces in degrees (0 north, 90 east), its lean. No row below counts them */
const STONES: readonly (readonly [x: number, z: number, h: number, faces: number, lean?: number])[] = [
  [102.5, 550.6, 0.72, 44], [102.8, 552.8, 0.64, 50], [102.9, 555.3, 0.78, 61], [104.9, 551.7, 0.68, 39], [105.3, 554.3, 0.75, 48], [107.3, 555.6, 0.62, 44],
  [107.4, 553.0, 0.7, 32], [109.3, 554.4, 0.72, 24], [109.3, 556.9, 0.64, 38], [111.4, 555.1, 0.78, 6], [113.5, 556.5, 0.68, 339], [113.8, 566.5, 0.75, 196],
  [113.8, 568.9, 0.62, 192], [115.7, 567.6, 0.7, 207], [115.8, 560.0, 0.72, 276], [116.1, 557.9, 0.64, 301], [116.2, 565.0, 0.78, 222], [118.0, 559.0, 1.2, 283],
  [118.0, 561.3, 1.05, 261], [118.3, 563.6, 1.16, 243], [120.2, 562.6, 1.12, 255], [120.4, 560.3, 1.02, 271],
];
/** the ring along the clearing's edge: every one low */
const EDGE: typeof STONES = [
  [98.9, 547.4, 0.62, 353, 6],
  [95.9, 547.4, 0.58, 14],
  [93.7, 548.5, 0.8, 19],
  [91.6, 550.1, 0.78, 33, 10],
  [90, 551.6, 0.75, 47],
  [89.1, 553.8, 0.72, 51],
  [88, 556.6, 0.7, 71],
  [87, 559.2, 0.66, 78],
  [87.2, 561.9, 0.62, 109],
  [86.9, 564.3, 0.58, 108],
  [87, 566.5, 0.8, 114, -9],
  [97.6, 579, 0.78, 182],
  [100.5, 578.4, 0.75, 197],
  [99.6, 550.2, 0.72, 358],
  [97.1, 550.2, 0.7, 8],
  [94.2, 551.3, 0.66, 23],
  [92, 553.2, 0.62, 33, 8],
  [90.1, 556.1, 0.58, 55, 10],
  [89.4, 558.9, 0.8, 88],
];
/** those of the ring that stand in the bamboo's own edge, outside the fight's ground */
const FRINGE: typeof STONES = [
  [86.6, 569, 0.78, 128, 8],
  [86.8, 571.4, 0.75, 133, -9],
  [86.5, 573.8, 0.72, 132, 6],
  [86.9, 576.3, 0.7, 150],
  [89.4, 579.2, 0.66, 159],
  [92.6, 579.6, 0.62, 172, 6],
];
const ALL = [...STONES, ...EDGE, ...FRINGE];
/** the fresh grave: the mound's middle, and what stands at its southern end */
const MOUND = { x: 112.0, z: 560.4, length: 3, width: 1.6, height: 0.3, faces: 338 };
const HEADSTONE = [112.7, 558.5, 0.8] as const;
const MARKER = [112.8, 558.09, 2.2] as const;
/** the graves with a candle, the headstone first; and the candles that belong to none of them */
const CANDLES = [[112.7, 558.5], [115.8, 560.0], [113.5, 556.5], [109.3, 556.9], [116.1, 557.9], [111.4, 555.1]];
const VOTIVES: readonly (readonly [x: number, z: number])[] = [
  [111.63, 559.1], [113.13, 559.62], [111.26, 560.12], [112.68, 560.98], [110.96, 560.94], [112.25, 561.78], [113.12, 565.95], [105.26, 555.01], [117.7, 564.31], [102.58, 553.46],
  [96.1, 548.1], [90.5, 552.1], [87.7, 559.3], [87.6, 566.2], [99.6, 550.9], [92.4, 553.8], [87.2, 568.6], [87.2, 575.7],
];
const WISPS = [114.9, 558.9] as const;
/** the five: x, z, and the way each looks in degrees */
const FIVE: readonly (readonly [name: string, x: number, z: number, faces: number])[] = [['sorcerer', 108.3, 559.8, 81], ['heavy', 112.7, 563.8, 192], ['phantom', 111.2, 562.4, 158], ['wanderer', 109.3, 562.5, 128], ['sorcerer', 115.2, 562.3, 239]];
/** where he is when it begins */
const START = [107.4, 568.4] as const;
/** the angle between a yaw and a direction in degrees, 0 … 180 */
const offBy = (yaw: number, degrees: number): number => { const d = (((yaw * 180) / Math.PI - degrees) % 360 + 360) % 360; return Math.min(d, 360 - d); };
/** a height is met to 1 cm (the level is rounded to 1 mm) */
const CM = 0.01;
/** the hollow's floor, row by row: [z, the farthest x] */
const HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]];
/** the ronin's floor */
const FLOOR = { x0: 88, x1: 106, z0: 565.5, z1: 577.5 };

/** `f` with the switches set so, and put back whatever happens */
function switched<R>(on: boolean, guards: boolean, f: () => R, waiting: string[] = []): R {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards, waiting: MOURNERS.waiting };
  Object.assign(MOURNERS, { on, guards, waiting });
  try {
    return f();
  } finally {
    Object.assign(MOURNERS, was);
  }
}
/** the missing hollow, for these rows only */
function lower(L: Level): void {
  const t = L.terrain;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
  for (const [z, reach] of HOLLOW) for (let x = 112; x <= reach; x += 2) t.heights[at(x, z)] = t.heights[at(110, z)];
}
/** the finished level with the place on it, and whether its hollow had to be cut here. `waiting`: the classes that stay away (none: all five) */
const built = (seed: number, guards: boolean, waiting: string[] = []): { L: Level; cut: boolean } =>
  switched(true, guards, () => {
    const L = buildJourney(seed);
    expect(MOURNERS_OF.has(L), 'leg 4 calls the job').toBe(true);
    const cut = MOURNERS_OF.get(L)!.missing === 'hollow';
    if (cut) {
      lower(L);
      mournersAfterStretch(L, JOURNEY_PARTS.get(L)!, STRETCH_OF.get(L));
    }
    return { L, cut };
  }, waiting);
const placeOf = (L: Level): MournersPlace => {
  const r = MOURNERS_OF.get(L);
  if (!r || r.missing) throw new Error(`the graveyard was not built: ${r?.missing ?? 'no record'}`);
  return r;
};
const mid = (s: Solid): [number, number] => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
/** how far (x, z) lies from a solid's plan (below 0 inside a round one) */
const planDist = (s: Solid, x: number, z: number): number => {
  const b = s.box;
  if (s.shape === 'cylinder') return Math.hypot(x - mid(s)[0], z - mid(s)[1]) - Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  return Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z));
};
/** every metre (or `step`) of the fight's ground */
const ground = (step = 1): [number, number][] => {
  const out: [number, number][] = [];
  for (let x = 86; x <= 122; x += step) for (let z = 546; z <= 580; z += step) if (inMourners(x, z)) out.push([x, z]);
  return out;
};
/** the level without its enemies, and the real player in it, with his combat kit */
const playerOn = (l: Level) => {
  const sim = new Sim({ ...l, solids: [...l.solids], zones: [...l.zones], spawns: { ...l.spawns, enemies: [] }, checkpoints: [] });
  const { p } = realPlayer(sim);
  const ev = { returned: '' };
  sim.events.on('playerReturned', (e) => void (ev.returned = e.reason));
  return { sim, p, ev };
};

for (const seed of SEEDS)
  describe(`the mourners' graveyard, seed ${seed}`, () => {
    let off: Level;
    /** the clearing and the hollow, without the pieces */
    let bare: Level;
    let L: Level;
    let R: MournersPlace;
    let hf: Heightfield;
    let ph: PhysicsWorld;
    let cut = false;
    const solid = (id: number) => L.solids.find((s) => s.id === id)!;
    const decor = (id: number) => L.decor.find((d) => d.id === id)!;
    /** the ground's lowest and highest under a solid */
    const under = (s: Solid) => {
      let [lo, hi] = [Infinity, -Infinity];
      const { min, max } = s.box;
      const [w, d] = [max.x - min.x, max.z - min.z];
      for (let i = 0; i <= 12; i++) for (let k = 0; k <= 12; k++) { const h = hf.height(min.x + (w * i) / 12, min.z + (d * k) / 12); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      return { lo, hi };
    };
    /** how high a solid stands over the highest ground under it */
    const over = (s: Solid) => s.box.max.y - under(s).hi;
    beforeAll(() => {
      off = switched(false, false, () => buildJourney(seed));
      MOURNERS.bare = true;
      try {
        bare = switched(true, false, () => buildJourney(seed));
      } finally {
        MOURNERS.bare = false;
      }
      ({ L, cut } = built(seed, false));
      R = placeOf(L);
      hf = new Heightfield(L.terrain);
      ph = new PhysicsWorld(L);
      const G = ground(0.5);
      const canes = L.decor.filter((d) => d.kind === 'bamboo' && inMourners(d.pos.x, d.pos.z)).length;
      const thickets = L.zones.filter((q) => q.kind === 'thicket' && inMourners((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2)).length;
      console.log(
        `MOURNERS seed ${seed}: the hollow ${cut ? 'MISSING, cut by this test' : 'is there'}; gone ${R.removed.solids.length} solids, ${R.removed.decor.length} decor; left on the ground: ${canes} canes, ${thickets} thickets; ` +
          `the deepest growth on it ${Math.max(...G.map(([x, z]) => denseDepth({ level: L, physics: ph }, { x, y: hf.height(x, z), z }))).toFixed(2)} m`,
      );
    }, T);

    it('1a. off: the job does nothing at all, and leaves no record', () => {
      expect(MOURNERS_OF.has(off)).toBe(false);
      expect((STRETCH_OF.get(off)!.replaced ?? []).filter((q) => q.by === MOURNERS.by)).toEqual([]);
      const was = JSON.stringify([off, STRETCH_OF.get(off)]);
      switched(false, true, () => mournersAfterStretch(off, JOURNEY_PARTS.get(off)!, STRETCH_OF.get(off)));
      expect(JSON.stringify([off, STRETCH_OF.get(off)]) === was, 'the level is as it was').toBe(true);
      expect(MOURNERS_OF.has(off)).toBe(false);
    }, T);

    it('1c. off: the far bank as it was before the graveyard: no hollow, no clearing, both dead ends, bamboo over the rest', () => {
      expect(VALLEY_RECESS_OF.has(off), 'the hollow is not cut').toBe(false);
      expect(VALLEY_RECESS_OF.has(L), 'with the graveyard it is').toBe(true);
      expect([...off.solids, ...off.decor].filter((q) => /^(mourners-|heart-well)/.test(q.tag ?? '')).map((q) => `${q.id} ${q.tag}`)).toEqual([]);
      const end = (l: Level, id: string) => { const q = (l.paths ?? []).find((p) => p.id === `forest-trail-${id}`)?.points.at(-1); return q && [Math.round(q.x), Math.round(q.z)]; };
      expect([end(off, 'J19-D9'), end(off, 'J19-D10')]).toEqual([[95, 586], [102, 567]]);
      expect([end(L, 'J19-D9'), end(L, 'J19-D10')]).toEqual([undefined, [106, 578]]);
      const hunt = (l: Level) => l.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
      // (19 discs and one dead end less: the way in takes the place of the other)
      expect(hunt(L).clearings!.length - hunt(off).clearings!.length).toBe(18);
      expect(hunt(off).clearings!.filter((c) => c.pos.x > 85 && c.pos.z < 590).map((c) => [Math.round(c.pos.x), Math.round(c.pos.z)])).toEqual([[95, 586], [102, 567]]);
      const [h, w] = [new Heightfield(off.terrain), new PhysicsWorld(off)];
      expect(denseDepth({ level: off, physics: w }, { x: 92, y: h.height(92, 571), z: 571 }), 'bamboo over the clearing').toBeGreaterThan(1.5);
    });

    it('1b. on: only what its record names is new or gone', () => {
      const bad: string[] = [];
      const news = { solids: [R.trunk, R.ring, R.roof, ...R.stones, R.headstone, R.marker], decor: [R.decor.tree, R.decor.well, ...R.decor.stones, R.decor.headstone, R.decor.mound, ...R.decor.candles, ...R.decor.votives] };
      for (const k of ['solids', 'decor'] as const) {
        const own = new Set(news[k]);
        expect(new Set(L[k].map((q) => q.id)).size, `${k}: each id once`).toBe(L[k].length);
        expect(L[k].filter((q) => own.has(q.id)).length, `${k}: every piece of the record`).toBe(own.size);
        // (whoever builds after the graveyard, as the grove at the stables, counts on from its highest id: with the pieces there his ids are
        // higher by exactly as many as they are, and nothing else about his pieces differs)
        const last = Math.max(...own);
        const others = L[k].filter((q) => !own.has(q.id)).map((q) => (q.id > last ? { ...q, id: q.id - own.size } : q));
        const [a, b] = [new Map(bare[k].map((q) => [q.id, JSON.stringify(q)])), new Map(others.map((q) => [q.id, JSON.stringify(q)]))];
        expect(b.size, `${k}: each id once, without the pieces`).toBe(others.length);
        expect([...b.keys()].filter((id) => !a.has(id)).sort((p, q) => p - q), `new ${k} that the record does not name`).toEqual([]);
        expect([...a.keys()].filter((id) => !b.has(id)).sort((p, q) => p - q), `${k} gone`).toEqual([...R.removed[k]].sort((p, q) => p - q));
        for (const [id, q] of a) if (b.has(id) && b.get(id) !== q) bad.push(`${k} ${id} changed`);
        // (and the stretch's own list says the same)
        const listed = (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.by === MOURNERS.by && `${q.kind}s`.startsWith(k));
        expect(listed.filter((q) => q.added).map((q) => q.id)).toEqual(expect.arrayContaining(news[k]));
        expect(listed.filter((q) => q.removed).map((q) => q.id)).toEqual(R.removed[k]);
        expect(listed.length).toBe(news[k].length + R.removed[k].length);
      }
      expect(L.hunts!.filter((g) => g.id !== R.growth)).toEqual(bare.hunts);
      expect(L.hunts!.length).toBe(bare.hunts!.length + 1);
      // (the ground is the terrain's: the same but for the hollow this test may have cut)
      const same = { ...bare, terrain: { ...bare.terrain, heights: [...bare.terrain.heights] } };
      if (cut) lower(same);
      for (const k of new Set([...Object.keys(same), ...Object.keys(L)]) as Set<keyof Level>)
        if (k !== 'solids' && k !== 'decor' && k !== 'hunts' && JSON.stringify(same[k]) !== JSON.stringify(L[k])) bad.push(`the level's ${k} changed`);
      expect(bad).toEqual([]);
    }, T);

    it('2. every piece stands where the plan says, and on the ground', () => {
      const at = (what: string, q: [number, number], x: number, z: number) => expect(Math.hypot(q[0] - x, q[1] - z), `${what} at (${q[0].toFixed(2)}, ${q[1].toFixed(2)})`).toBeLessThanOrEqual(0.01);
      const round = (what: string, s: Solid, o: { x: number; z: number; r: number; y0: number; y1: number; material: string; tag: string; slide?: true }, base: number) => {
        at(what, mid(s), o.x, o.z);
        expect([s.shape, s.material, s.tag, s.climbable, s.slideTop], what).toEqual(['cylinder', o.material, o.tag, false, o.slide]);
        for (const w of [s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z]) expect(Math.abs(w / 2 - o.r), `${what}: its radius`).toBeLessThanOrEqual(0.01);
        expect(Math.abs(s.box.min.y - base - o.y0), `${what}: its foot`).toBeLessThanOrEqual(0.01);
        expect(Math.abs(s.box.max.y - base - o.y1), `${what}: its top`).toBeLessThanOrEqual(0.01);
      };
      const lies = (id: number, kind: DecorKind, tag: string, x: number, z: number) => {
        const d = decor(id);
        expect([d.kind, d.tag]).toEqual([kind, tag]);
        at(tag, [d.pos.x, d.pos.z], x, z);
        expect(Math.abs(d.pos.y - hf.height(x, z)), `${tag}: on the ground`).toBeLessThanOrEqual(0.01);
        return d;
      };
      // the tree
      const tree = lies(R.decor.tree, 'blossom', 'mourners-tree', 97.8, 560);
      expect(tree.scale * 8.6).toBeCloseTo(21, 2);
      expect(trunkVariantIndex(tree.seed)).toBe(2);
      for (let s = 1; s < tree.seed; s++) expect(trunkVariantIndex(s)).not.toBe(2);
      round('the trunk', solid(R.trunk), { x: 97.8, z: 560, r: 1.32, y0: -0.6, y1: 12, material: 'wood', tag: 'trunk' }, hf.height(97.8, 560));
      // the well: its open side toward the way in, one closed body to its roof
      const base = hf.height(95.2, 563.1);
      expect(offBy(lies(R.decor.well, 'routeMarker', 'heart-well', 95.2, 563.1).yaw, 37), 'the well: its open side').toBeLessThan(0.1);
      round('the ring', solid(R.ring), { x: 95.2, z: 563.1, r: 1.15, y0: -0.6, y1: 2.37, material: 'stone', tag: 'heart-well', slide: true }, base);
      round('the roof', solid(R.roof), { x: 95.2, z: 563.1, r: 1.35, y0: 2.37, y1: 3.6, material: 'roof', tag: 'heart-well-roof', slide: true }, base);
      // the stones, each with its face and its lean for the renderer
      const upright = (what: string, s: Solid, [x, z, h]: readonly [x: number, z: number, h: number, ...rest: unknown[]], o: { w: number; d: number; material: string; tag: string }) => {
        at(what, mid(s), x, z);
        expect([s.material, s.tag, s.slideTop, s.climbable, s.shape ?? 'box'], what).toEqual([o.material, o.tag, true, false, 'box']);
        expect(s.box.max.x - s.box.min.x, `${what}: its width`).toBeCloseTo(o.w, 2);
        expect(s.box.max.z - s.box.min.z, `${what}: its depth`).toBeCloseTo(o.d, 2);
        expect(Math.abs(over(s) - h), `${what}: its height`).toBeLessThanOrEqual(CM);
        expect(Math.abs(under(s).lo - 0.4 - s.box.min.y), `${what}: how deep it is set`).toBeLessThanOrEqual(CM);
      };
      const faces = (what: string, id: number, tag: string, x: number, z: number, way: number, lean = 0) => {
        const d = lies(id, 'routeMarker', tag, x, z);
        expect(offBy(d.yaw, way), `${what}: the way it faces`).toBeLessThan(0.1);
        expect([d.scale, d.seed], `${what}: its lean`).toEqual([1, 100 + Math.round(lean)]);
      };
      const STONE = { w: 0.44, d: 0.62, material: 'stone' };
      expect([R.stones.length, R.decor.stones.length], 'the stones').toEqual([ALL.length, ALL.length]);
      ALL.forEach((q, i) => {
        const what = `stone ${i + 1} at (${q[0]}, ${q[1]})`;
        upright(what, solid(R.stones[i]), q, { ...STONE, tag: 'mourners-grave' });
        faces(what, R.decor.stones[i], 'mourners-grave', q[0], q[1], q[3], q[4]);
      });
      // the fresh grave: no solid on the mound itself
      upright('the headstone', solid(R.headstone), HEADSTONE, { ...STONE, tag: 'mourners-headstone' });
      faces('the headstone', R.decor.headstone, 'mourners-headstone', HEADSTONE[0], HEADSTONE[1], MOUND.faces);
      upright('the marker', solid(R.marker), MARKER, { w: 0.2, d: 0.2, material: 'wood', tag: 'mourners-marker' });
      expect(offBy(lies(R.decor.mound, 'routeMarker', 'mourners-mound', MOUND.x, MOUND.z).yaw, MOUND.faces), 'the mound: its long axis').toBeLessThan(0.1);
      const F = MOURNERS.fresh;
      expect([F.length, F.width, F.height], 'the mound: its size').toEqual([MOUND.length, MOUND.width, MOUND.height]);
      const axis = forwardFromYaw((MOUND.faces * Math.PI) / 180);
      /** how far (x, z) lies outside the mound's rectangle */
      const offMound = (x: number, z: number) => {
        const [dx, dz] = [x - MOUND.x, z - MOUND.z];
        return Math.hypot(Math.max(0, Math.abs(dx * axis.x + dz * axis.z) - MOUND.length / 2), Math.max(0, Math.abs(dx * axis.z - dz * axis.x) - MOUND.width / 2));
      };
      expect(L.solids.filter((s) => offMound(...mid(s)) < 0.3 && over(s) > 0).map((s) => `#${s.id} ${s.tag}`), 'solids on the mound').toEqual([]);
      // the candles: 0.75 m from the stone toward the fresh grave; the headstone's beside it
      expect(R.decor.candles.length).toBe(CANDLES.length);
      CANDLES.forEach(([x, z], i) => {
        const d = Math.hypot(MOUND.x - x, MOUND.z - z);
        const [cx, cz] = i === 0 ? [112.005, 558.219] : [x + ((MOUND.x - x) / d) * 0.75, z + ((MOUND.z - z) / d) * 0.75];
        lies(R.decor.candles[i], 'routeMarker', 'mourners-candle', cx, cz);
        expect(offMound(cx, cz), `candle ${i + 1}: beside the mound, not on it`).toBeGreaterThan(0.2);
        expect([...STONES, HEADSTONE].some(([a, b]) => a === x && b === z), `candle ${i + 1}: a stone stands at (${x}, ${z})`).toBe(true);
      });
      expect(R.decor.votives.length).toBe(VOTIVES.length);
      VOTIVES.forEach(([x, z], i) => lies(R.decor.votives[i], 'routeMarker', 'mourners-votive', x, z));
      // (no gap under what stands on the ground)
      for (const id of [R.trunk, R.ring, ...R.stones, R.headstone, R.marker]) expect(solid(id).box.min.y, `#${id} ${solid(id).tag}`).toBeLessThan(under(solid(id)).lo);
    });

    it('3. low in the clearing: only the trunk, the well and the marker rise over 0.8 m, and nothing at the back of the hollow over 1.2 m', () => {
      const tall = new Set([R.trunk, R.ring, R.roof, R.marker]);
      const high = L.solids
        .filter((s) => !tall.has(s.id) && inMourners(...mid(s)))
        .filter((s) => over(s) > (s.box.min.x < 116.9 ? 0.8 : 1.2) + CM)
        .map((s) => `#${s.id} ${s.tag ?? s.material} at (${mid(s).map((v) => v.toFixed(1)).join(', ')}): ${over(s).toFixed(2)} m`);
      expect(high).toEqual([]);
    });

    it('3b. room at the graves: every gap between stones, trunk, well, marker and rock is closed or at least 1.2 m; none of the ring within 3 m of the way in or 2 m of the well', () => {
      const ids = [...R.stones, R.headstone, R.marker, R.trunk, R.ring];
      const gap = (a: Solid, b: Solid) => {
        const [r, o] = a.shape === 'cylinder' ? [a, b] : [b, a];
        if (r.shape === 'cylinder') { const c = mid(r); return planDist(o, c[0], c[1]) - (r.box.max.x - r.box.min.x) / 2; }
        const d = (k: 'x' | 'z') => Math.max(0, a.box.min[k] - b.box.max[k], b.box.min[k] - a.box.max[k]);
        return Math.hypot(d('x'), d('z'));
      };
      const narrow: string[] = [];
      let least = Infinity;
      ids.forEach((i, n) => ids.slice(0, n).forEach((k) => {
        const g = gap(solid(i), solid(k));
        if (g > 0.01) least = Math.min(least, g);
        if (g > 0.01 && g < 1.2) narrow.push(`#${i} (${mid(solid(i)).map((v) => v.toFixed(1)).join(', ')}) to #${k} (${mid(solid(k)).map((v) => v.toFixed(1)).join(', ')}): ${g.toFixed(2)} m`);
      }));
      console.log(`MOURNERS seed ${seed} gaps: the narrowest open one ${least.toFixed(2)} m`);
      expect(narrow).toEqual([]);
      for (const [x, z] of [...EDGE, ...FRINGE]) {
        expect(Math.hypot(x - 105.5, z - 578), `the stone at (${x}, ${z}) to the way in`).toBeGreaterThan(3.4);
        expect(planDist(solid(R.ring), x, z), `the stone at (${x}, ${z}) to the well`).toBeGreaterThan(2.4);
      }
    });

    it('4. at least 1.4 m free between the trunk and the ring', () => {
      const [x, z] = mid(solid(R.ring));
      expect(planDist(solid(R.trunk), x, z) - 1.15).toBeGreaterThanOrEqual(1.4);
    });

    it("5. the ronin's floor: no solid, no tree, nowhere steeper than 10 degrees", () => {
      const F = FLOOR;
      expect(L.solids.filter(({ box: b }) => b.max.x > F.x0 && b.min.x < F.x1 && b.max.z > F.z0 && b.min.z < F.z1).map((s) => `#${s.id} ${s.tag ?? s.material} at (${mid(s).map((v) => v.toFixed(1)).join(', ')})`)).toEqual([]);
      expect(L.decor.filter((d) => TREE_KINDS.has(d.kind) && d.pos.x >= F.x0 && d.pos.x <= F.x1 && d.pos.z >= F.z0 && d.pos.z <= F.z1).map((d) => `${d.kind} ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`)).toEqual([]);
      let worst = { deg: 0, at: '' };
      for (let x = F.x0; x <= F.x1; x += 0.5) for (let z = F.z0; z <= F.z1; z += 0.5) if (hf.slopeDeg(x, z) > worst.deg) worst = { deg: hf.slopeDeg(x, z), at: `(${x}, ${z})` };
      expect(worst.deg, `the steepest, at ${worst.at}`).toBeLessThanOrEqual(10);
    });

    it('6. the great tree is the only maple, pine or blossom on the ground', () => {
      expect(L.decor.filter((d) => ['maple', 'pine', 'blossom'].includes(d.kind) && inMourners(d.pos.x, d.pos.z)).map((d) => d.id)).toEqual([R.decor.tree]);
      // (and no old bamboo stem)
      expect(L.decor.filter((d) => d.kind === 'bamboo' && inMourners(d.pos.x, d.pos.z)).map((d) => d.id)).toEqual([]);
    });

    it('7. the five posts: on open ground, clear of every solid, 2 to 4 m from the middle of the fresh grave and facing it', () => {
      expect(MOURNERS.five.map((p) => [p.name, p.x, p.z])).toEqual(FIVE.map(([name, x, z]) => [name, x, z]));
      MOURNERS.five.forEach((p, i) => {
        const who = `${p.name} at (${p.x}, ${p.z})`;
        expect(inMourners(p.x, p.z), who).toBe(true);
        expect(denseDepth({ level: L, physics: ph }, { x: p.x, y: hf.height(p.x, p.z), z: p.z }), `${who}: in no growth`).toBe(0);
        expect(ph.waterAt(p.x, p.z), `${who}: dry`).toBeNull();
        expect(hf.slopeDeg(p.x, p.z), `${who}: level enough to stand`).toBeLessThan(35);
        expect(Math.min(...L.solids.map((s) => planDist(s, p.x, p.z))), `${who}: the nearest solid`).toBeGreaterThanOrEqual(0.6);
        const d = Math.hypot(MOUND.x - p.x, MOUND.z - p.z);
        expect(d, `${who}: how far from the grave`).toBeGreaterThanOrEqual(2);
        expect(d, `${who}: how far from the grave`).toBeLessThanOrEqual(4);
        expect(offBy(p.yaw, FIVE[i][3]), `${who}: his yaw`).toBeLessThan(0.1);
        expect(offBy(p.yaw, (yawOf({ x: MOUND.x - p.x, y: 0, z: MOUND.z - p.z }) * 180) / Math.PI), `${who}: his face to the grave`).toBeLessThan(1);
      });
    });

    it('7b. the start: the nearest of the five is at least 5 m from him, the place where the wisps rise at least 8 m', () => {
      const from = (x: number, z: number) => Math.hypot(x - START[0], z - START[1]);
      expect([MOURNERS.wisps.x, MOURNERS.wisps.z]).toEqual([...WISPS]);
      for (const [name, x, z] of FIVE) expect(from(x, z), `${name} at (${x}, ${z})`).toBeGreaterThanOrEqual(5);
      expect(from(...WISPS), 'the wisps').toBeGreaterThanOrEqual(8);
    });

    it('8. nobody stays on top: from the trunk and the roof of the well the real player is on the ground within 4 s, and walks away', () => {
      const alone = (l: Level) => void Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
      const held: string[] = [];
      for (const [name, id] of [['the trunk', R.trunk], ['the roof', R.roof]] as const) {
        const [x, z] = mid(solid(id));
        const r0 = (solid(id).box.max.x - solid(id).box.min.x) / 2;
        // (on its middle, and near its rim to all four sides)
        for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = rig({ x: x + dx * r0 * 0.8, y: solid(id).box.max.y, z: z + dz * r0 * 0.8 }, { yaw: 0, settle: 0, level: alone });
          r.run(240);
          const from = { ...r.p.pos };
          const where = `${name} (${dx}, ${dz}): ${r.p.motor.mode} at (${from.x.toFixed(2)}, ${from.y.toFixed(2)}, ${from.z.toFixed(2)})`;
          if (!r.p.motor.grounded || r.p.body.groundSolid || Math.abs(from.y - hf.height(from.x, from.z)) > 0.3) {
            held.push(`${where}, not on the ground`);
            continue;
          }
          // (away: some way of eight takes him 1.5 m off; the piece itself may stand in the others)
          let went = 0;
          for (let k = 0; k < 8 && went < 1.5; k++) {
            r.run(60, { yaw: (k * Math.PI) / 4, down: ['forward'] });
            went = Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z);
          }
          if (went < 1.5) held.push(`${where}, cannot walk away`);
        }
      }
      expect(held).toEqual([]);
    }, T);

    it('8b. nobody gets wedged among the stones or between them and the rock: from every metre of the graveyard the real player walks away', () => {
      // (one level for all of them: he is set down anew at each place)
      const { sim, p, ev } = playerOn(L);
      const near = L.solids.filter((s) => planDist(s, 104, 563) < 40);
      const held: string[] = [];
      let n = 0;
      // (among the graves round the fresh one every metre; along the edge, and in the bamboo behind it, all places near a stone)
      const beside = (x: number, z: number) => [...EDGE, ...FRINGE].some((q) => Math.hypot(q[0] - x, q[1] - z) < 1.7);
      for (let x = 84; x <= 122; x += 1)
        for (let z = 545; z <= 582; z += 1) {
          if (!((x >= 101 && inMourners(x, z)) || beside(x, z)) || hf.slopeDeg(x, z) > 45 || near.some((s) => planDist(s, x, z) < 0.42)) continue;
          n++;
          p.respawn({ x, y: hf.height(x, z) + 0.05, z }, sim.context(emptyInput(), FIXED_DT));
          ev.returned = '';
          for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
          const from = { ...p.pos };
          let went = 0;
          for (let k = 0; k < 8 && went < 1.5; k++) {
            for (let i = 0; i < 45; i++) sim.step(scriptedInput(['forward'], [], [], -Math.PI / 2 + (k * Math.PI) / 4), FIXED_DT);
            went = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
          }
          if (went < 1.5 || ev.returned) held.push(`(${x}, ${z}): ${went.toFixed(2)} m${ev.returned ? `, put back by the game (${ev.returned})` : ''}`);
        }
      console.log(`MOURNERS seed ${seed}: walked away from ${n} places among the stones`);
      expect(n).toBeGreaterThan(100);
      expect(held).toEqual([]);
    }, T);

    it('8c. tops: no foothold and no rest on a stone, the headstone, the marker or the roof of the well', () => {
      const { sim, p } = playerOn(L);
      const roof = solid(R.roof);
      const caps = [...R.stones, R.headstone, R.marker, R.roof].map((id) => solid(id).box);
      // (the highest ground under his feet: the samples the physics takes)
      const floor = (q: { x: number; z: number }) => Math.max(...[[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => hf.height(q.x + a * 0.315, q.z + b * 0.315)));
      // (beside one of them, off the ground or hanging: the lowest top is 0.6 m up)
      const held = (q: { x: number; y: number; z: number }) =>
        (p.body.mode === 'ledgeHang' || q.y - floor(q) > 0.3) && caps.some((c) => Math.hypot(Math.max(0, c.min.x - q.x, q.x - c.max.x), Math.max(0, c.min.z - q.z, q.z - c.max.z)) < 2.5);
      // (the roof is round: the corners of its box are air)
      const skip = (q: { x: number; z: number }) => { const d = planDist(roof, q.x, q.z); return d > -0.1 && d < 1; };
      const r = capDrops(sim, p, caps, 2, held, { grid: 0.6, skip });
      console.log(
        `MOURNERS seed ${seed} tops: ${caps.length} tops, ${r.touched} of ${r.drops} drops touched, ${r.unplaced} without a clear start, from at least ${r.clearance.toFixed(2)} m; ${r.moves} moves, ${r.doubles} double jumps; ` +
          `${r.footholds.length} footholds, ${r.footholds.filter((q) => q.rest).length} of them rests; ${r.rescued} put back; covered: ${r.covered.join(', ') || 'none'}; stuck elsewhere: ${r.elsewhere.join(', ') || 'none'}; ${r.faults.length} faults`,
      );
      expect(r.faults.slice(0, 20)).toEqual([]);
      expect(r.footholds).toEqual([]);
      expect(r.touched).toBeGreaterThan(r.drops / 2);
    }, T);

    // (THE ROCK'S FOOT: in its inner corners his feet rest up to 1.59 m over the floor, on the highest ground under his whole width, with no
    // stone near (`valleyRecess.test.ts`). FOOT is that and 0.2 m; over it the rock goes on sheer. So this is no foothold, unless he gets on
    // from there: from every high place he reached all the chains are tried once more)
    it('8d. no way up: from the ground beside every stone near the rock, and again from the highest places reached, he never stands or hangs over the foot of the rock', () => {
      const FOOT = 1.8;
      const { sim, p, ev } = playerOn(L);
      // (north and south of the hollow x 110 is no longer the clearing: there its last row counts)
      const floor = (z: number) => hf.height(110, Math.max(552, Math.min(574, z)));
      /** the nearest place, within 4 m, where the rock has risen 1 m */
      const rock = (x: number, z: number) => {
        let best: { d: number; yaw: number } | null = null;
        for (let a = -4; a <= 4; a += 0.25)
          for (let b = -4; b <= 4; b += 0.25) {
            const d = Math.hypot(a, b);
            if (d > 0 && d <= 4 && (!best || d < best.d) && hf.height(x + a, z + b) > floor(z + b) + 1) best = { d, yaw: yawOf({ x: a, y: 0, z: b }) };
          }
        return best;
      };
      const near = L.solids.filter((s) => planDist(s, 112, 562) < 24);
      const bad: string[] = [];
      let [stones, tries, jumps, returned, highest] = [0, 0, 0, 0, -Infinity];
      /** the high places he came to rest on, one for each 0.4 m */
      const high = new Map<string, { x: number; y: number; z: number }>();
      sim.events.on('jump', () => void jumps++);
      for (const id of [...R.stones.slice(0, STONES.length), R.headstone]) {
        const [x, z] = mid(solid(id));
        const to = rock(x, z);
        if (!to) continue;
        stones++;
        // (two starts: the first free ones of: the stone between him and the rock, beside it, before it)
        const starts = [4, 2, -2, 3, -3, 1, -1, 0]
          .map((k) => forwardFromYaw(to.yaw + (k * Math.PI) / 4))
          .map((f) => ({ x: x + f.x, y: hf.height(x + f.x, z + f.z), z: z + f.z }))
          .filter((q) => hf.slopeDeg(q.x, q.z) <= 35 && near.every((s) => planDist(s, q.x, q.z) >= 0.5))
          .slice(0, 2);
        if (!starts.length) bad.push(`the stone at (${x.toFixed(1)}, ${z.toFixed(1)}): no ground beside it to start from`);
        for (const from of starts)
          for (const turn of [-60, -30, 0, 30, 60])
            CHAINS.forEach((chain, c) => {
              const yaw = to.yaw + (turn * Math.PI) / 180;
              const what = `the stone at (${x.toFixed(1)}, ${z.toFixed(1)}), from (${from.x.toFixed(1)}, ${from.z.toFixed(1)}), ${turn} degrees off the rock, chain ${c + 1}`;
              p.respawn(from, sim.context(emptyInput(), FIXED_DT));
              for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
              tries++;
              if (!p.body.grounded || p.body.groundSolid) return void bad.push(`${what}: he does not stand on the ground first`);
              ev.returned = '';
              let rest = 0;
              for (let k = 0; k < chain[0] + 180 && rest < 10; k++) {
                chainStep(sim, p, yaw, k, chain);
                if (ev.returned) return void returned++;
                // (out of the clearing on its open sides: no longer this row's ground)
                if (p.pos.x < 100 || (p.pos.x < 110 && (p.pos.z < 546 || p.pos.z > 580))) return;
                const stays = p.body.grounded || p.body.mode === 'ledgeHang';
                const up = p.pos.y - floor(p.pos.z);
                if (stays) highest = Math.max(highest, up);
                if (stays && up > 1.2) high.set(`${Math.round(p.pos.x / 0.4)},${Math.round(p.pos.z / 0.4)}`, { ...p.pos });
                if (stays && up > FOOT) return void bad.push(`${what}: ${p.body.grounded ? 'on his feet' : 'hanging'} at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${up.toFixed(2)} m over the floor`);
                rest = stays && k > chain[0] + 70 ? rest + 1 : 0;
              }
            });
      }
      // (once more from up there: on his feet first, then every chain in eight directions)
      let [again, stood, second] = [0, 0, -Infinity];
      for (const from of [...high.values()])
        for (let turn = 0; turn < 8; turn++)
          for (const [c, chain] of CHAINS.entries()) {
            const yaw = (turn * Math.PI) / 4;
            p.respawn({ x: from.x, y: from.y + 0.02, z: from.z }, sim.context(emptyInput(), FIXED_DT));
            sim.step(emptyInput(), FIXED_DT);
            again++;
            if (p.body.grounded && p.pos.y - floor(p.pos.z) > 1) stood++;
            ev.returned = '';
            for (let k = 0; k < chain[0] + 150; k++) {
              chainStep(sim, p, yaw, k, chain);
              if (ev.returned) { returned++; break; }
              if (p.pos.x < 100 || (p.pos.x < 110 && (p.pos.z < 546 || p.pos.z > 580))) break;
              if (!p.body.grounded && p.body.mode !== 'ledgeHang') continue;
              const up = p.pos.y - floor(p.pos.z);
              second = Math.max(second, up);
              if (up <= FOOT) continue;
              bad.push(`again from (${from.x.toFixed(1)}, ${from.z.toFixed(1)}), ${turn * 45} degrees, chain ${c + 1}: ${p.body.grounded ? 'on his feet' : 'hanging'} at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${up.toFixed(2)} m over the floor`);
              break;
            }
          }
      console.log(`MOURNERS seed ${seed} no way up, once more: from ${high.size} high places ${again} tries, ${stood} of them on his feet up there first; the highest then ${second.toFixed(2)} m over the floor`);
      // (at most of them he cannot stand at all, he only came across: set down there he is on the ground at once)
      if (high.size) expect(stood, 'from some of them he really started on his feet up there').toBeGreaterThan(0);
      console.log(`MOURNERS seed ${seed} no way up: ${stones} stones within 4 m of the rock, ${tries} tries, ${jumps} jumps, ${returned} put back by the game; the highest he stood or hung ${highest.toFixed(2)} m over the floor; ${bad.length} faults`);
      expect(stones).toBeGreaterThan(0);
      expect(jumps).toBeGreaterThan(tries / 2);
      expect(bad.slice(0, 20)).toEqual([]);
    }, T);

    it('8e. room: a body of 0.6 m radius gets everywhere it fits, and from each of the five posts to the middle of the floor of the ronin', () => {
      const near = L.solids.filter((s) => planDist(s, 104, 563) < 40);
      const fits = (x: number, z: number) => {
        if (!inMourners(x, z) || hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) return false;
        const y = hf.height(x, z);
        return near.every((s) => s.box.max.y <= y + 0.05 || s.box.min.y >= y + 1.7 || planDist(s, x, z) >= 0.6);
      };
      // (the places are 0.5 m apart, the ways between them are looked for every 0.25 m: a narrow gap may lie between two places)
      const [X0, Z0, STEP] = [85, 545, 0.25];
      const key = (i: number, k: number) => i * 1000 + k;
      const free = new Set<number>();
      for (let i = 0; i <= (123 - X0) / STEP; i++) for (let k = 0; k <= (581 - Z0) / STEP; k++) if (fits(X0 + i * STEP, Z0 + k * STEP)) free.add(key(i, k));
      const cell = (x: number, z: number) => key(Math.round((x - X0) / STEP), Math.round((z - Z0) / STEP));
      const start = cell(98, 568);
      expect(free.has(start), 'he fits at (98, 568)').toBe(true);
      const seen = new Set([start]);
      // (a set grows while it is walked through)
      for (const c of seen) for (const di of [-1, 0, 1]) for (const dk of [-1, 0, 1]) { const n = c + key(di, dk); if (free.has(n)) seen.add(n); }
      const cutOff = [...free].map((c) => [Math.floor(c / 1000), c % 1000]).filter(([i, k]) => i % 2 === 0 && k % 2 === 0 && !seen.has(key(i, k))).map(([i, k]) => `(${X0 + i * STEP}, ${Z0 + k * STEP})`);
      console.log(`MOURNERS seed ${seed} room: he fits at ${free.size} points, ${seen.size} of them connected`);
      expect(cutOff, 'cut off from (98, 568)').toEqual([]);
      expect(seen.has(cell(97, 571.5)), 'the middle of the floor of the ronin').toBe(true);
      for (const [name, x, z] of FIVE) {
        expect(fits(x, z), `${name}: he fits at his post`).toBe(true);
        expect(seen.has(cell(x, z)), `${name} at (${x}, ${z}): a way to the floor of the ronin`).toBe(true);
      }
    });

    it('8f. the lanes of the wisps: a corridor 1 m wide from where they rise meets nothing over 0.8 m', () => {
      const tall = L.solids.filter((s) => planDist(s, 104, 563) < 40 && over(s) > 0.8 + CM);
      const met = new Set<string>();
      for (const [x1, z1] of [START, [97.4, 564.6], [90, 571], [97, 571.5], [105, 575]] as const) {
        const n = Math.ceil(Math.hypot(x1 - WISPS[0], z1 - WISPS[1]) / 0.05);
        for (let k = 0; k <= n; k++) {
          const [x, z] = [WISPS[0] + ((x1 - WISPS[0]) * k) / n, WISPS[1] + ((z1 - WISPS[1]) * k) / n];
          // (the marker may stand in the corridor's outermost 0.2 m)
          for (const s of tall) if (planDist(s, x, z) < (s.id === R.marker ? 0.3 : 0.5)) met.add(`to (${x1}, ${z1}): #${s.id} ${s.tag ?? s.material} at (${mid(s).map((v) => v.toFixed(1)).join(', ')})`);
        }
      }
      expect([...met]).toEqual([]);
    });

    it('8g. the view in: from the way in each of the five shows at 1.0 m and 1.5 m, the marker shows its top, and they stand 1.1 m apart', () => {
      const [ex, ez] = [105.6, 577.5];
      const eye = { x: ex, y: hf.height(ex, ez) + 2.6, z: ez };
      // (only solids block here: the same solids over ground far below)
      const bare = new PhysicsWorld({ ...L, terrain: { ...L.terrain, heights: L.terrain.heights.map(() => -1000) } });
      const blocked: string[] = [];
      const look = (what: string, to: { x: number; y: number; z: number }, own?: number) => {
        const hit = bare.raycast(eye, to, (s) => s.id === own);
        if (hit) blocked.push(`${what}: behind #${hit.solid?.id} ${hit.solid?.tag ?? hit.solid?.material} at (${hit.point.x.toFixed(1)}, ${hit.point.z.toFixed(1)})`);
      };
      for (const [name, x, z] of FIVE) for (const up of [1.0, 1.5]) look(`${name} at (${x}, ${z}), ${up} m up`, { x, y: hf.height(x, z) + up, z });
      look('the top of the marker', { x: MARKER[0], y: solid(R.marker).box.max.y - 0.02, z: MARKER[1] }, R.marker);
      expect(blocked).toEqual([]);
      // (side by side: the angle between two neighbours, at the distance of the nearer one)
      const seen = FIVE.map(([name, x, z]) => ({ name, yaw: Math.atan2(x - ex, ez - z), d: Math.hypot(x - ex, z - ez) })).sort((a, b) => a.yaw - b.yaw);
      for (let i = 1; i < seen.length; i++) {
        const [a, b] = [seen[i - 1], seen[i]];
        expect(Math.min(a.d, b.d) * Math.sin(b.yaw - a.yaw), `${a.name} beside ${b.name}`).toBeGreaterThanOrEqual(1.1);
      }
    });

    it('the ground is open: no bamboo deeper than 0.3 m anywhere on it', () => {
      const deep: string[] = [];
      for (const [x, z] of ground(0.5)) {
        const d = denseDepth({ level: L, physics: ph }, { x, y: hf.height(x, z), z });
        if (d > 0.3) deep.push(`${d.toFixed(2)} m at (${x}, ${z})`);
      }
      expect(deep).toEqual([]);
    });

    it('9. a risen wisp always finds a place: 7 to 10 m from the player, on the ground, 1 m from every solid', () => {
      const near = L.solids.filter((s) => planDist(s, 102, 563) < 40);
      const free = ground(0.5).filter(([x, z]) => near.every((s) => planDist(s, x, z) >= 1));
      const none = ground().filter(([x, z]) => !free.some(([a, b]) => { const d = Math.hypot(a - x, b - z); return d >= 7 && d <= 10; }));
      expect(none).toEqual([]);
    });

    it("10. the camera's tag is on the trunk, and on no other solid within 40 m", () => {
      expect(L.solids.filter((s) => s.cameraTag === 'duel-tree' && Math.hypot(mid(s)[0] - 98, mid(s)[1] - 563) <= 40).map((s) => s.id)).toEqual([R.trunk]);
    });

    it('11. built twice, the level is the same', () => {
      const again = built(seed, false).L;
      for (const k of new Set([...Object.keys(L), ...Object.keys(again)]) as Set<keyof Level>) expect(JSON.stringify(again[k]) === JSON.stringify(L[k]), `the level's ${k}`).toBe(true);
      expect(placeOf(again)).toEqual(R);
    }, T);

    it('12. the five come with their own switch only: one group of their own, standing still, no part of the hunt', () => {
      expect(R.guards).toBeUndefined();
      expect(L.spawns.enemies).toEqual(bare.spawns.enemies);
      const { L: G } = built(seed, true);
      const g = placeOf(G).guards!;
      const n = bare.spawns.enemies.length;
      expect(G.spawns.enemies.slice(0, n)).toEqual(bare.spawns.enemies);
      const five = G.spawns.enemies.slice(n);
      expect(five.map((e) => String(e.class))).toEqual(['sorcerer', 'heavy', 'phantom', 'wanderer', 'sorcerer']);
      expect(five.map((e) => e.id)).toEqual(g.ids);
      expect(g.ids, 'fixed for good: a saved run knows them by these').toEqual([7711, 7712, 7713, 7714, 7715]);
      expect(new Set(G.spawns.enemies.map((e) => e.id)).size, 'every id once').toBe(n + 5);
      expect(Math.max(...g.ids)).toBeLessThan(10_000);
      expect(five.every((e) => e.groupId === g.group)).toBe(true);
      expect(g.group, 'fixed for good: the save keeps the fight by it').toBe(7701);
      expect(bare.spawns.enemies.some((e) => e.groupId === g.group)).toBe(false);
      five.forEach((e, i) => {
        expect([e.kind, e.patrol, e.ambush]).toEqual(['ninja', undefined, undefined]);
        const p = MOURNERS.five[i];
        expect([e.pos.x, e.pos.z, e.yaw]).toEqual([p.x, p.z, p.yaw]);
        expect([e.pos.x, e.pos.z], `the ${i + 1}. of the five`).toEqual([FIVE[i][1], FIVE[i][2]]);
        expect(Math.abs(e.pos.y - hf.height(p.x, p.z))).toBeLessThanOrEqual(0.01);
      });
      // the ronin's own ground, and nobody else's: round his post, and his floor, the larger one, to whose middle he goes in a straight line
      expect(five.map((e) => e.ground?.length)).toEqual([undefined, undefined, undefined, 2, undefined]);
      const [own, wide] = five[3].ground!.map((b) => [b.min.x, b.max.x, b.min.z, b.max.z]);
      expect([own, wide]).toEqual([[104.5, 110.5, 561, 567], [FLOOR.x0, FLOOR.x1, FLOOR.z0, FLOOR.z1]]);
      for (let k = 0; k <= 60; k++) {
        const [x, z] = [five[3].pos.x + ((97 - five[3].pos.x) * k) / 60, five[3].pos.z + ((571.5 - five[3].pos.z) * k) / 60];
        expect([own, wide].some(([x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1), `his way at (${x.toFixed(1)}, ${z.toFixed(1)}) lies on his ground`).toBe(true);
        expect(Math.min(...G.solids.filter((s) => s.box.max.y > hf.height(x, z) + 0.4 && s.box.min.y < hf.height(x, z) + 2).map((s) => planDist(s, x, z))), `a solid on his way at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThan(0.6);
      }
      // (the place itself is the same with them)
      expect(JSON.stringify([G.solids, G.decor, G.hunts]) === JSON.stringify([L.solids, L.decor, L.hunts])).toBe(true);
    }, T);

    it('12b. their fight is one battle: its ground is the clearing with its hollow and the floor of the ronin, its rules are the plan, nothing speaks against it but the missing classes', () => {
      expect((L.battles ?? []).some((b) => b.groupId === 7701), 'without the five no battle').toBe(false);
      const { L: G } = built(seed, true);
      const mine = (G.battles ?? []).filter((b) => b.groupId === 7701);
      expect(mine.length).toBe(1);
      const { ground, wisps, well, ...rules } = mine[0];
      // (7712: the knight)
      expect(rules).toEqual({ groupId: 7701, gap: 0.4, pressing: { max: 2, within: 6 }, opening: { quiet: 1.5, first: 7712, alone: 5, mourning: true } });
      expect([wisps!.from.x, wisps!.from.z]).toEqual([...WISPS]);
      expect([well!.x, well!.z]).toEqual([95.2, 563.1]);
      for (const p of [wisps!.from, well!]) expect(Math.abs(p.y - hf.height(p.x, p.z))).toBeLessThanOrEqual(CM);
      // the ground: all of the drawn one and of the ronin's floor; past them only at the narrow ends, and not far
      const line = mournersOutline();
      const toLine = (x: number, z: number) => Math.min(...line.map((a, i) => {
        const b = line[(i + 1) % line.length];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
      }));
      const missed: string[] = [];
      let past = 0;
      for (let x = 80; x <= 128; x += 0.25)
        for (let z = 540; z <= 586; z += 0.25) {
          const on = onGround(ground!, x, z);
          const drawn = inMourners(x, z) || (x >= FLOOR.x0 && x <= FLOOR.x1 && z >= FLOOR.z0 && z <= FLOOR.z1);
          if (drawn && !on) missed.push(`(${x}, ${z})`);
          if (on && !drawn) past = Math.max(past, toLine(x, z));
        }
      expect(missed.slice(0, 10)).toEqual([]);
      // (the ronin steps back, away from him: 8 m to the south and to the east of his post)
      for (let k = 0; k <= 8; k += 0.5) expect([onGround(ground!, 109.3 + k, 562.5), onGround(ground!, 109.3, 562.5 - k)], `${k} m from the ronin's post`).toEqual([true, true]);
      expect(onGround(ground!, ...START), 'he is on it where it begins').toBe(true);
      // what the battles' own check says: only the classes that have no part yet, and exactly these wait in the data. RED HERE when a class is
      // ready: take it from `MOURNERS.waiting`
      const says = battleProblems(G).filter((t) => t.startsWith('Battle 7701'));
      const lacks = says.flatMap((t) => /: \d+ \((\w+)\) is of a class that has no part/.exec(t)?.[1] ?? []);
      console.log(`MOURNERS seed ${seed} the battle: ${ground!.length} boxes, at most ${past.toFixed(2)} m past the drawn ground; still without a part: ${[...new Set(lacks)].join(', ') || 'nobody'}`);
      expect(says.filter((t) => !/is of a class that has no part/.test(t))).toEqual([]);
      expect(past).toBeLessThanOrEqual(2.6);
      expect([...new Set(lacks)].sort()).toEqual([...MOURNERS.waiting].sort());
      if (seed !== 1) return;
      // who waits stays away, one by one; with all of them waiting there is neither an enemy nor a battle
      const knight = built(seed, true, ['sorcerer', 'phantom', 'wanderer']).L;
      expect(knight.spawns.enemies.filter((e) => e.groupId === 7701).map((e) => e.id)).toEqual([7712]);
      expect(knight.battles?.find((b) => b.groupId === 7701)?.opening?.first).toBe(7712);
      const nobody = built(seed, true, ['sorcerer', 'heavy', 'phantom', 'wanderer']).L;
      expect(nobody.spawns.enemies).toEqual(bare.spawns.enemies);
      expect((nobody.battles ?? []).some((b) => b.groupId === 7701)).toBe(false);
    }, T);

    it("13. the growth does not overlap the hunt, and the ronin's floor is clear of both", () => {
      const own = L.hunts!.find((g) => g.id === R.growth)!;
      // (drawn: it names a trail that exists; and nobody hunts in it)
      expect(own.trails.every((id) => (L.paths ?? []).some((p) => p.id === id)) && own.trails.length > 0).toBe(true);
      expect(L.spawns.enemies.some((e) => e.ambush?.hunt === own.id)).toBe(false);
      expect(L.hunts!.some((h) => h.id === FOREST_HUNT.id)).toBe(true);
      const both: string[] = [];
      let n = 0;
      for (let x = 80.125; x < 116; x += 0.25)
        for (let z = 538.125; z < 566; z += 0.25) {
          if (!inPolygon(own.bounds, x, z)) continue;
          n++;
          for (const h of L.hunts!) if (h.id !== own.id && inPolygon(h.bounds, x, z)) both.push(`hunt ${h.id} at (${x}, ${z})`);
        }
      expect(n * 0.0625).toBeCloseTo(26.5 * 20, 0);
      expect(both.slice(0, 10)).toEqual([]);
      // (the floor's two northern corners lie outside the oval: the forest's design keeps them open too. The discs leave slivers along
      // their edges, under a tenth of the depth at which growth slows him wholly, 2.5 m)
      const deep: string[] = [];
      for (let x = FLOOR.x0; x <= FLOOR.x1; x += 0.25)
        for (let z = FLOOR.z0; z <= FLOOR.z1; z += 0.25) {
          const d = denseDepth({ level: L, physics: ph }, { x, y: hf.height(x, z), z });
          if (d > 0.25) deep.push(`${d.toFixed(2)} m deep at (${x}, ${z})`);
        }
      expect(deep).toEqual([]);
    });

    it('coming in he sees them: from the last metres of the trail no bamboo stands before the graves or the five; the ring is closed beside it', () => {
      const depth = (x: number, z: number) => denseDepth({ level: L, physics: ph }, { x, y: hf.height(x, z), z });
      const hidden: string[] = [];
      const rocky: string[] = [];
      const seen = [...STONES.map(([x, z, h]) => ({ x, z, up: h, man: false })), { x: HEADSTONE[0], z: HEADSTONE[1], up: HEADSTONE[2], man: false }, ...FIVE.map(([, x, z]) => ({ x, z, up: 1.5, man: true }))];
      for (const [x0, z0] of [[105.5, 578], [106.1, 580], [106.4, 582], [106, 584]])
        for (const { x: x1, z: z1, up, man } of seen) {
          const way = Array.from({ length: 81 }, (_, k): [number, number] => [x0 + ((x1 - x0) * k) / 80, z0 + ((z1 - z0) * k) / 80]);
          // (a stone deep in the hollow lies behind the rock's own corner from further up the trail: no bamboo hides it there. One of the five never may)
          const [y0, y1] = [hf.height(x0, z0) + 1.6, hf.height(x1, z1) + up];
          if (way.slice(0, -1).some(([x, z], k) => hf.height(x, z) > y0 + ((y1 - y0) * k) / 80)) {
            (man ? hidden : rocky).push(`from z ${z0} to (${x1}, ${z1}): the rock`);
            continue;
          }
          const cane = way.find(([x, z]) => !inMourners(x, z) && depth(x, z) > 0);
          if (cane) hidden.push(`from z ${z0} to (${x1}, ${z1}): bamboo at (${cane[0].toFixed(1)}, ${cane[1].toFixed(1)})`);
        }
      console.log(`MOURNERS seed ${seed}: stones behind the rock's corner: ${rocky.join('; ') || 'none'}`);
      expect(hidden).toEqual([]);
      // (from the trail's end itself every stone shows)
      expect(rocky.filter((q) => q.startsWith('from z 578 '))).toEqual([]);
      // (the ring beside the way in: thick, from 1 m behind the strip kept open toward the tree)
      for (const x of [94, 96, 98, 100]) expect(depth(x, 584), `the ring at (${x}, 584)`).toBeGreaterThan(1);
    });

    // (so far a list and no demand: whatever stands in it needs an exception from the check's owner, or a correction here, before the switch
    // is on in the code. Then it becomes `toEqual([])`)
    it('14. what the checks of the finished level say about the pieces', () => {
      const opts = { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain' as const, skipGaps: true };
      const before = new Set(validateLevel(bare, opts));
      const news = validateLevel(L, opts).filter((q) => !before.has(q));
      console.log(`MOURNERS seed ${seed} checks: ${before.size} remarks without the pieces, ${news.length} new ones with them`);
      for (const q of news) console.log(`MOURNERS seed ${seed} new: ${q.slice(0, 300)}`);
      expect(news.filter((q) => q.includes('slide-off cap')), 'the well is named in slideTop.ts, the stones are narrow').toEqual([]);
    }, T);

    it('the edge: one closed polygon round the oval and the hollow', () => {
      const P = mournersOutline();
      for (const p of P) if (p.x < 107) expect(((p.x - 98) / 12) ** 2 + ((p.z - 563) / 17) ** 2).toBeCloseTo(1, 2);
      for (const [z, reach] of HOLLOW) expect(P.some((p) => p.x === reach && p.z === z), `the hollow's row ${z}`).toBe(true);
      for (const [x, z] of [[98, 563], [86.2, 563], [98, 546.2], [98, 579.8], [121.8, 563], ...[...STONES, ...EDGE].map(([x, z]) => [x, z]), [HEADSTONE[0], HEADSTONE[1]], [MARKER[0], MARKER[1]], [...WISPS]]) expect(inMourners(x, z), `(${x}, ${z})`).toBe(true);
      for (const [x, z] of [[85.8, 563], [98, 545.8], [98, 580.2], [122.2, 563], [112, 551], [112, 575], ...FRINGE.map(([x, z]) => [x, z])]) expect(inMourners(x, z), `(${x}, ${z})`).toBe(false);
    });
  });
