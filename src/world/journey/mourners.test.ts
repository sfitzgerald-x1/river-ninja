// THE MOURNERS' GRAVEYARD, THE PLACE ALONE (`mourners.ts`), on the finished journey with its switch on against the same level with it off.
// Its numbers are written out here again, from the plan, so that a slip in the data fails.
// THE HOLLOW in the rock is World Terrain's: where it is missing, `lower` cuts it for these rows only (each of its rows as high as at
// x 110) and the job runs again on that ground; the call in `leg4.ts` is proved all the same, by the record it leaves.
// Seeds 1 – 3; JOURNEY_LONG=1: 1 – 12.
import { beforeAll, describe, expect, it } from 'vitest';
import type { DecorKind, Level, Solid } from '../../core/contract';
import { yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { rig } from '../../mechanics/player/testkit';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { TREE_KINDS } from '../metrics';
import { STRETCH_OF } from '../stretch';
import { trunkVariantIndex } from '../trunks';
import { FOREST_HUNT, inPolygon } from './forestHunt';
import { inMourners, MOURNERS, MOURNERS_OF, mournersAfterStretch, mournersOutline, type MournersPlace } from './mourners';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const FRONT = [[110.4, 555.0], [112.2, 558.2], [113.2, 561.4], [113.3, 564.6], [112.4, 567.8], [110.6, 570.9]];
const BACK = [[114.2, 556.6], [116.0, 560.3], [116.2, 564.0], [114.0, 568.0]];
/** the hollow's floor, row by row: [z, the farthest x] */
const HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]];
/** the ronin's floor */
const FLOOR = { x0: 88, x1: 106, z0: 565.5, z1: 577.5 };

/** `f` with the switches set so, and put back whatever happens */
function switched<R>(on: boolean, guards: boolean, f: () => R): R {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards };
  Object.assign(MOURNERS, { on, guards });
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
/** the finished level with the place on it, and whether its hollow had to be cut here */
const built = (seed: number, guards: boolean): { L: Level; cut: boolean } =>
  switched(true, guards, () => {
    const L = buildJourney(seed);
    expect(MOURNERS_OF.has(L), 'leg 4 calls the job').toBe(true);
    const cut = MOURNERS_OF.get(L)!.missing === 'hollow';
    if (cut) {
      lower(L);
      mournersAfterStretch(L, JOURNEY_PARTS.get(L)!, STRETCH_OF.get(L));
    }
    return { L, cut };
  });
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

for (const seed of SEEDS)
  describe(`the mourners' graveyard, seed ${seed}`, () => {
    let off: Level;
    let L: Level;
    let R: MournersPlace;
    let hf: Heightfield;
    let ph: PhysicsWorld;
    let cut = false;
    const solid = (id: number) => L.solids.find((s) => s.id === id)!;
    const decor = (id: number) => L.decor.find((d) => d.id === id)!;
    /** the ground's lowest and highest under a plan rectangle grown by `pad` */
    const under = (s: Solid, pad = 0) => {
      let [lo, hi] = [Infinity, -Infinity];
      const { min, max } = s.box;
      const [w, d] = [max.x - min.x + 2 * pad, max.z - min.z + 2 * pad];
      for (let i = 0; i <= 12; i++) for (let k = 0; k <= 12; k++) { const h = hf.height(min.x - pad + (w * i) / 12, min.z - pad + (d * k) / 12); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      return { lo, hi };
    };
    beforeAll(() => {
      off = switched(false, false, () => buildJourney(seed));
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

    it('1b. on: only what its record names is new or gone', () => {
      const bad: string[] = [];
      const news = { solids: [R.trunk, R.ring, R.roof, ...R.stones], decor: [R.decor.tree, R.decor.well, ...R.decor.candles] };
      for (const k of ['solids', 'decor'] as const) {
        const [a, b] = [new Map(off[k].map((q) => [q.id, JSON.stringify(q)])), new Map(L[k].map((q) => [q.id, JSON.stringify(q)]))];
        expect(b.size, `${k}: each id once`).toBe(L[k].length);
        expect([...b.keys()].filter((id) => !a.has(id)).sort((p, q) => p - q), `new ${k}`).toEqual([...news[k]].sort((p, q) => p - q));
        expect([...a.keys()].filter((id) => !b.has(id)).sort((p, q) => p - q), `${k} gone`).toEqual([...R.removed[k]].sort((p, q) => p - q));
        for (const [id, q] of a) if (b.has(id) && b.get(id) !== q) bad.push(`${k} ${id} changed`);
        // (and the stretch's own list says the same)
        const listed = (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.by === MOURNERS.by && `${q.kind}s`.startsWith(k));
        expect(listed.filter((q) => q.added).map((q) => q.id)).toEqual(expect.arrayContaining(news[k]));
        expect(listed.filter((q) => q.removed).map((q) => q.id)).toEqual(R.removed[k]);
        expect(listed.length).toBe(news[k].length + R.removed[k].length);
      }
      expect(L.hunts!.filter((g) => g.id !== R.growth)).toEqual(off.hunts);
      expect(L.hunts!.length).toBe(off.hunts!.length + 1);
      // (the ground is the terrain's: the same but for the hollow this test may have cut)
      const same = { ...off, terrain: { ...off.terrain, heights: [...off.terrain.heights] } };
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
      expect(tree.scale * 8.6).toBeCloseTo(14, 2);
      expect(trunkVariantIndex(tree.seed)).toBe(2);
      for (let s = 1; s < tree.seed; s++) expect(trunkVariantIndex(s)).not.toBe(2);
      round('the trunk', solid(R.trunk), { x: 97.8, z: 560, r: 0.9, y0: -0.6, y1: 12, material: 'wood', tag: 'trunk' }, hf.height(97.8, 560));
      // the well: its open side toward the way in, (105.5, 576.6), one closed body to its roof
      const base = hf.height(95.5, 562.9);
      const yaw = yawOf({ x: 105.5 - 95.5, y: 0, z: 576.6 - 562.9 });
      expect(lies(R.decor.well, 'routeMarker', 'heart-well', 95.5, 562.9).yaw).toBeCloseTo(yaw, 2);
      round('the ring', solid(R.ring), { x: 95.5, z: 562.9, r: 1.15, y0: -0.6, y1: 2.37, material: 'stone', tag: 'heart-well', slide: true }, base);
      round('the roof', solid(R.roof), { x: 95.5, z: 562.9, r: 1.35, y0: 2.37, y1: 3.6, material: 'roof', tag: 'heart-well-roof', slide: true }, base);
      // the stones and the candles
      expect([R.stones.length, R.decor.candles.length]).toEqual([10, 6]);
      [...FRONT, ...BACK].forEach(([x, z], i) => {
        const s = solid(R.stones[i]);
        at(`stone ${i + 1}`, mid(s), x, z);
        expect([s.material, s.tag, s.slideTop, s.shape ?? 'box']).toEqual(['stone', 'mourners-grave', undefined, 'box']);
        expect(s.box.max.x - s.box.min.x).toBeCloseTo(0.44, 2);
        expect(s.box.max.z - s.box.min.z).toBeCloseTo(0.62, 2);
        const g = under(s);
        expect(s.box.max.y - g.hi, `stone ${i + 1}: its height`).toBeGreaterThanOrEqual(0.6);
        expect(s.box.max.y - g.hi, `stone ${i + 1}: its height`).toBeLessThanOrEqual(0.8);
        expect(Math.abs(g.lo - 0.4 - s.box.min.y), `stone ${i + 1}: how deep it is set`).toBeLessThanOrEqual(0.01);
      });
      FRONT.forEach(([x, z], i) => lies(R.decor.candles[i], 'routeMarker', 'mourners-candle', x - 0.75, z));
      // (no gap under what stands on the ground)
      for (const id of [R.trunk, R.ring, ...R.stones]) expect(solid(id).box.min.y, `#${id} ${solid(id).tag}`).toBeLessThan(under(solid(id)).lo);
    });

    it('3. no stone is higher than 0.8 m over the ground within 0.5 m of it', () => {
      for (const id of R.stones) expect(solid(id).box.max.y - under(solid(id), 0.5).hi, `#${id}`).toBeLessThanOrEqual(0.8);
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

    it('7. the five posts: on open ground, clear of every solid, 2 to 4 m from a front stone and facing it', () => {
      expect(MOURNERS.five.map((p) => [p.name, p.x, p.z])).toEqual([['sorcerer', 107.7, 554.7], ['heavy', 109.3, 558.8], ['phantom', 110.9, 563.0], ['wanderer', 109.4, 567.1], ['sorcerer', 107.9, 571.3]]);
      for (const p of MOURNERS.five) {
        const who = `${p.name} at (${p.x}, ${p.z})`;
        expect(inMourners(p.x, p.z), who).toBe(true);
        expect(denseDepth({ level: L, physics: ph }, { x: p.x, y: hf.height(p.x, p.z), z: p.z }), `${who}: in no growth`).toBe(0);
        expect(ph.waterAt(p.x, p.z), `${who}: dry`).toBeNull();
        expect(hf.slopeDeg(p.x, p.z), `${who}: level enough to stand`).toBeLessThan(35);
        expect(Math.min(...L.solids.map((s) => planDist(s, p.x, p.z))), `${who}: the nearest solid`).toBeGreaterThanOrEqual(0.6);
        const [sx, sz] = [...FRONT].sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.z) - Math.hypot(b[0] - p.x, b[1] - p.z))[0];
        const d = Math.hypot(sx - p.x, sz - p.z);
        expect(d, who).toBeGreaterThanOrEqual(2);
        expect(d, who).toBeLessThanOrEqual(4);
        expect(p.yaw, `${who}: his face`).toBeCloseTo(yawOf({ x: sx - p.x, y: 0, z: sz - p.z }), 2);
      }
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
      const alone = (l: Level) => void Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
      const near = L.solids.filter((s) => planDist(s, 114, 563) < 16);
      const held: string[] = [];
      let n = 0;
      for (let x = 109; x <= 122; x += 1)
        for (let z = 552; z <= 574; z += 1) {
          if (!inMourners(x, z) || hf.slopeDeg(x, z) > 45 || near.some((s) => planDist(s, x, z) < 0.42)) continue;
          n++;
          const r = rig({ x, y: hf.height(x, z) + 0.05, z }, { yaw: 0, settle: 0, level: alone });
          r.run(30);
          const from = { ...r.p.pos };
          let went = 0;
          for (let k = 0; k < 8 && went < 1.5; k++) {
            r.run(45, { yaw: -Math.PI / 2 + (k * Math.PI) / 4, down: ['forward'] });
            went = Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z);
          }
          if (went < 1.5) held.push(`(${x}, ${z}): ${went.toFixed(2)} m`);
        }
      console.log(`MOURNERS seed ${seed}: walked away from ${n} places among the stones`);
      expect(n).toBeGreaterThan(100);
      expect(held).toEqual([]);
    }, T);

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
      expect(L.spawns.enemies).toEqual(off.spawns.enemies);
      const { L: G } = built(seed, true);
      const g = placeOf(G).guards!;
      const n = off.spawns.enemies.length;
      expect(G.spawns.enemies.slice(0, n)).toEqual(off.spawns.enemies);
      const five = G.spawns.enemies.slice(n);
      expect(five.map((e) => String(e.class))).toEqual(['sorcerer', 'heavy', 'phantom', 'wanderer', 'sorcerer']);
      expect(five.map((e) => e.id)).toEqual(g.ids);
      expect(new Set(G.spawns.enemies.map((e) => e.id)).size, 'every id once').toBe(n + 5);
      expect(Math.max(...g.ids)).toBeLessThan(10_000);
      expect(five.every((e) => e.groupId === g.group)).toBe(true);
      expect(g.group, 'fixed for good: the save keeps the fight by it').toBe(7701);
      expect(off.spawns.enemies.some((e) => e.groupId === g.group)).toBe(false);
      five.forEach((e, i) => {
        expect([e.kind, e.patrol, e.ambush]).toEqual(['ninja', undefined, undefined]);
        const p = MOURNERS.five[i];
        expect([e.pos.x, e.pos.z, e.yaw]).toEqual([p.x, p.z, p.yaw]);
        expect(Math.abs(e.pos.y - hf.height(p.x, p.z))).toBeLessThanOrEqual(0.01);
      });
      // (the place itself is the same with them)
      expect(JSON.stringify([G.solids, G.decor, G.hunts]) === JSON.stringify([L.solids, L.decor, L.hunts])).toBe(true);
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
      for (const [x0, z0] of [[105.5, 578], [106.1, 580], [106.4, 582], [106, 584]])
        for (const [x1, z1] of [...FRONT, ...BACK, ...MOURNERS.five.map((p) => [p.x, p.z])])
          for (let k = 0; k <= 80; k++) {
            const [x, z] = [x0 + ((x1 - x0) * k) / 80, z0 + ((z1 - z0) * k) / 80];
            if (!inMourners(x, z) && depth(x, z) > 0) { hidden.push(`from z ${z0} to (${x1}, ${z1}): bamboo at (${x.toFixed(1)}, ${z.toFixed(1)})`); break; }
          }
      expect(hidden).toEqual([]);
      // (the ring beside the way in: thick, from 1 m behind the strip kept open toward the tree)
      for (const x of [94, 96, 98, 100]) expect(depth(x, 584), `the ring at (${x}, 584)`).toBeGreaterThan(1);
    });

    it('the edge: one closed polygon round the oval and the hollow', () => {
      const P = mournersOutline();
      for (const p of P) if (p.x < 107) expect(((p.x - 98) / 12) ** 2 + ((p.z - 563) / 17) ** 2).toBeCloseTo(1, 2);
      for (const [z, reach] of HOLLOW) expect(P.some((p) => p.x === reach && p.z === z), `the hollow's row ${z}`).toBe(true);
      for (const [x, z] of [[98, 563], [86.2, 563], [98, 546.2], [98, 579.8], [121.8, 563], ...FRONT, ...BACK, [MOURNERS.wisps.x, MOURNERS.wisps.z]]) expect(inMourners(x, z), `(${x}, ${z})`).toBe(true);
      for (const [x, z] of [[85.8, 563], [98, 545.8], [98, 580.2], [122.2, 563], [112, 551], [112, 575]]) expect(inMourners(x, z), `(${x}, ${z})`).toBe(false);
    });
  });
