// THE SNOW ROCKS on the built journey, with the real player. Seed 1; JOURNEY_LONG=1: seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { rig } from '../mechanics/player/testkit';
import { REACH } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { NORTH_LIFT } from './northLift';
import { SNOW_ROCKS, SNOW_ROCKS_OF } from './snowRocks';
import { STRETCH_OF } from './stretch';
import { VALLEY_GORGE } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** the crest of the rock face World Terrain raises behind the shelf (its own number) */
const FACE_CREST = 89.7;

for (const seed of SEEDS)
  describe(`the snow rocks, seed ${seed}`, () => {
    const L = buildJourney(seed);
    const hf = new Heightfield(L.terrain);
    const R = SNOW_ROCKS_OF.get(L)!;
    const K = SNOW_ROCKS.lookout;
    const own = R.lookout.ids.map((id) => L.solids.find((q) => q.id === id)!);
    const alone = (l: Level) => Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });

    it('the lookout: recorded, one crag, 3 m over the shelf, leaning out over the edge, nothing lower than the edge, clear behind, no gap to fall into', () => {
      const added = (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.kind === 'solid' && q.added && q.by === SNOW_ROCKS.by).map((q) => q.id);
      expect([...added].sort()).toEqual([...R.lookout.ids].sort());
      expect(new Set(own.map((q) => q.group)).size).toBe(1);
      expect(L.solids.filter((q) => q.group === R.lookout.group).length).toBe(own.length);
      expect(own.filter((q) => q.tag === SNOW_ROCKS.walk).map((q) => q.id)).toEqual(R.lookout.walk);
      expect(R.lookout.top - R.lookout.ground).toBeCloseTo(K.top, 2);
      // THE STANDING PLACE: 3 × 3 m, whole, at one height
      for (let x = K.x - K.half + 0.05; x < K.x + K.half; x += 0.1) for (let z = K.z0 + 0.05; z < K.z1; z += 0.1)
        expect(own.some((q) => q.box.max.y === R.lookout.top && x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z), `(${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(true);
      // (nothing of it over the gorge)
      expect(Math.max(...own.map((q) => q.box.max.x))).toBeLessThan(VALLEY_GORGE.west);
      const out = own.filter((q) => q.box.min.z < NORTH_LIFT.z - 1e-6);
      expect(Math.min(...out.map((q) => q.box.min.z))).toBeLessThan(NORTH_LIFT.z - 1.2);
      for (const q of out) for (let x = q.box.min.x; x <= q.box.max.x; x += 0.25) expect(q.box.min.y).toBeGreaterThan(hf.height(x, NORTH_LIFT.z));
      // (the camera's room: 8 m behind the top nothing else stands over the shelf)
      const crowd = L.solids.filter((q) => !own.includes(q) && q.box.max.x > K.x - 5 && q.box.min.x < K.x + 5 && q.box.max.z > K.z0 && q.box.min.z < K.z1 + 8 && q.box.max.y > R.lookout.ground + 1);
      expect(crowd.map((q) => `#${q.id} ${q.tag}`)).toEqual([]);
      // (no slot between two of its pieces: 0.5 … 1.4 m apart, both over 1.2 m, nothing between)
      const slots: string[] = [];
      own.forEach((a, i) => own.slice(i + 1).forEach((b) => {
        const [ox, oz] = [Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x), Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z)];
        const gap = ox > 0.3 ? -oz : oz > 0.3 ? -ox : 0;
        if (gap < 0.5 || gap > 1.4) return;
        const [cx, cz] = ox > 0.3 ? [(Math.max(a.box.min.x, b.box.min.x) + Math.min(a.box.max.x, b.box.max.x)) / 2, (Math.min(a.box.max.z, b.box.max.z) + Math.max(a.box.min.z, b.box.min.z)) / 2] : [(Math.min(a.box.max.x, b.box.max.x) + Math.max(a.box.min.x, b.box.min.x)) / 2, (Math.max(a.box.min.z, b.box.min.z) + Math.min(a.box.max.z, b.box.max.z)) / 2];
        const floor = Math.max(hf.height(cx, cz), ...own.filter((q) => cx > q.box.min.x && cx < q.box.max.x && cz > q.box.min.z && cz < q.box.max.z).map((q) => q.box.max.y));
        if (Math.min(a.box.max.y, b.box.max.y) - floor > 1.2) slots.push(`#${a.id} and #${b.id}: ${gap.toFixed(2)} m`);
      }));
      expect(slots).toEqual([]);
      console.log(`LOOKOUT seed ${seed}: shelf ${R.lookout.ground.toFixed(2)}, top ${R.lookout.top}, ${own.length} pieces (${R.lookout.walk.length} walked on); Phase's highest hold from it ${(R.lookout.top + REACH.upPhase).toFixed(2)}`);
      // (the shared table: with Phase he takes hold at most REACH.upPhase over his feet)
      expect(R.lookout.top + REACH.upPhase).toBeLessThan(FACE_CREST - 2);
    });

    it('its way up is no staircase: two boulders of clearly different size, then the slab, each rise low enough to walk', () => {
      const walked = own.filter((q) => q.tag === SNOW_ROCKS.walk && q.box.max.y < R.lookout.top - 0.05);
      expect(walked.length).toBe(2);
      const tops = [...new Set([...walked.map((q) => q.box.max.y), R.lookout.top])].sort((a, b) => a - b);
      for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBeLessThanOrEqual(0.385);
      // (from the snow onto the first, where the way turns west onto it)
      const first = walked.sort((a, b) => a.box.max.y - b.box.max.y)[0].box;
      expect(first.max.y - hf.height(first.max.x + 0.35, 662.4)).toBeLessThanOrEqual(0.385);
      // (the bigger more than twice the smaller)
      const size = walked.map((q) => (q.box.max.x - q.box.min.x) * (q.box.max.z - q.box.min.z)).sort((a, b) => a - b);
      for (let i = 1; i < size.length; i++) expect(size[i] / size[i - 1]).toBeGreaterThan(2);
    });

    it('is walked up from the end of its path without a jump, straight on or from either side, and back down', () => {
      // (the path ends at (55.2, 668.5), coming from the north; the gorge's rim is at x 58)
      for (const x of [55.2, 51.3, 56.8]) {
        const z = 671;
        const r = rig({ x, y: hf.height(x, z), z }, { yaw: 0, level: alone });
        const go = (tx: number, tz: number) => r.until(() => Math.hypot(r.p.pos.x - tx, r.p.pos.z - tz) < 0.35, () => ({ yaw: Math.atan2(tx - r.p.pos.x, tz - r.p.pos.z), down: ['forward'] }), 600);
        // (up the bank, west onto the big boulder, south over the second, east along the slab)
        const way: [number, number][] = [[K.x + 1.0, 666.5], [K.x + 0.5, 662.4], [K.x - 1.5, 662.4], [K.x - 1.55, 660.0], [K.x, 658.6]];
        for (const [tx, tz] of way) expect(go(tx, tz), `to (${tx.toFixed(1)}, ${tz}) from x ${x.toFixed(1)}: at (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)}, ${r.p.pos.z.toFixed(1)})`).toBeGreaterThanOrEqual(0);
        expect(r.p.pos.y).toBeCloseTo(R.lookout.top, 1);
        expect(r.p.motor.grounded).toBe(true);
        for (const [tx, tz] of [...way].reverse()) expect(go(tx, tz)).toBeGreaterThanOrEqual(0);
        expect(r.events('jump')).toEqual([]);
      }
    }, 300_000);

    it('let go anywhere on it or beside it, he is never held: he stands, or slides to the ground, and can walk away', () => {
      const stuck: string[] = [];
      for (let x = K.x - 5; x <= VALLEY_GORGE.west - 0.4; x += 0.9) for (let z = 658.6; z <= 668; z += 0.9) {
        const r = rig({ x, y: R.lookout.top + 1.5, z }, { yaw: 0, level: alone });
        r.run(90);
        const from = { ...r.p.pos };
        r.run(90, { yaw: 0, down: ['forward'] });
        if (Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z) < 1.5) stuck.push(`(${x.toFixed(1)}, ${z.toFixed(1)}): ${r.p.motor.mode} at (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)}, ${r.p.pos.z.toFixed(1)})`);
      }
      expect(stuck).toEqual([]);
    }, 300_000);
  });
