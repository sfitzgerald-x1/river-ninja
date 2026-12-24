// THE EARTH BENCH UNDER THE SAKURA MAZE's TRAIL (`sakuraBank.ts`): off, the level as it was; on, the trail is level across from z -146 to -102 and runs into the
// old ground without a step, nothing outside its own ground changes, the curving fence is the same to the byte, no new sheer face (> 70 deg, > 4 m), no new blade
// (`terrainRibs`), no structure and no enemy's post on or beside the edited cells. Seed 1; the long form (`JOURNEY_LONG=1`): seeds 1–3.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { SAKURA_MAZE, sakuraTrail } from './journey/sakuraMaze';
import { smoothWay } from './journey/smoothWay';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';
import { SAKURA_BANK as A, SAKURA_BANK_LAST, SAKURA_BANK_ON, sakuraBankLine } from './sakuraBank';

const SHIPPED = SAKURA_BANK_ON.on;
afterEach(() => void (SAKURA_BANK_ON.on = SHIPPED));
const built = (seed: number, on: boolean): Level => {
  SAKURA_BANK_ON.on = on;
  return buildJourney(seed);
};
const deg = (v: number) => (Math.atan(v) * 180) / Math.PI;
type P2 = readonly [number, number];

/** at each point of the trail: its tilt across (over 2.4 m), its grade along */
function walk(hf: Heightfield, pts: readonly P2[]): { z: number; cross: number; grade: number }[] {
  return pts.slice(1, -1).map(([x, z], i) => {
    const [a, b] = [pts[i], pts[i + 2]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
    return { z, cross: deg(Math.abs(hf.height(x - tz * 1.2, z + tx * 1.2) - hf.height(x + tz * 1.2, z - tx * 1.2)) / 2.4), grade: Math.abs(hf.height(b[0], b[1]) - hf.height(a[0], a[1])) / l };
  });
}

describe("the earth bench under the sakura maze's trail", () => {
  it('its line is the trail as walked, from z -148 to z -100', () => {
    const line = sakuraBankLine(), way = sakuraTrail();
    expect([line[0][1], line.at(-1)![1]]).toEqual([A.stretch.z0, A.stretch.z1]);
    for (const p of line.slice(1, -1)) expect(way.some((q) => q[0] === p[0] && q[1] === p[1]), `(${p})`).toBe(true);
    expect(Math.min(...line.map((p) => p[0]))).toBeGreaterThanOrEqual(A.stretch.x0);
  });

  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: level across, no step at its ends, nothing else moved`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true), { cells, droppedTrunks, bankDecor, cleared } = { ...SAKURA_BANK_LAST };
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);

      const t = on.terrain, h0 = new Heightfield(off.terrain), h1 = new Heightfield(t), cs = t.cellSize;
      const moved: P2[] = [], outside: string[] = [];
      let most = 0;
      t.heights.forEach((y, i) => {
        const dy = Math.abs(y - off.terrain.heights[i]);
        if (dy < 1e-9) return;
        const x = t.originX + (i % t.cols) * cs, z = t.originZ + Math.floor(i / t.cols) * cs;
        moved.push([x, z]);
        most = Math.max(most, dy);
        // (a whole cell round it changes)
        if (x - cs < A.keep.x0 || z - cs < A.keep.z0 || z + cs > A.keep.z1) outside.push(`(${x}, ${z})`);
      });
      /** metres to the nearest edited cell: 0 on one */
      const toEdited = (x: number, z: number) => Math.min(...moved.map(([a, b]) => Math.hypot(Math.max(0, Math.abs(x - a) - cs), Math.max(0, Math.abs(z - b) - cs))));

      const trail = sakuraTrail().filter(([x, z]) => x > A.stretch.x0 && z > -149 && z < -97);
      const [w0, w1] = [walk(h0, trail), walk(h1, trail)];
      const cross = (w: typeof w0) => Math.max(...w.filter((q) => q.z >= -146 && q.z <= -102).map((q) => q.cross));
      const grade = (w: typeof w0) => Math.max(...w.map((q) => q.grade));
      const side = smoothWay(SAKURA_MAZE.sides.camp2), steep = (h: Heightfield) => Math.max(...side.map(([x, z]) => h.slopeDeg(x, z)));

      const posts = on.spawns.enemies.flatMap((e) => [e.pos, ...(e.patrol ?? [])].map((p) => ({ id: e.id, d: toEdited(p.x, p.z) }))).sort((a, b) => a.d - b.d);
      const faces = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
      const ribs = (l: Level) => terrainRibs(l, reliefFeatures(RELIEF_OF.get(l)!).ribExempt);
      const oldRibs = new Set(ribs(off).map((q) => `${q.x},${q.z}`)), newRibs = ribs(on).filter((q) => !oldRibs.has(`${q.x},${q.z}`));
      const fence = (l: Level) => JSON.stringify(l.solids.filter((s) => s.tag?.startsWith('camp-watch')));
      const stones = on.decor.filter((d) => d.tag === 'sakura-bank').length;

      console.log(
        `SAKURA BANK seed ${seed}: ${cells} vertices (up to ${most.toFixed(2)} m); cross ${cross(w0).toFixed(1)}° -> ${cross(w1).toFixed(1)}°, grade ${(grade(w0) * 100).toFixed(0)}% -> ${(grade(w1) * 100).toFixed(0)}%; ` +
        `camp 2's side path ${steep(h0).toFixed(0)}° -> ${steep(h1).toFixed(0)}°; droppedTrunks ${droppedTrunks}, bankDecor ${bankDecor} (${stones} stones in the level); ` +
        `faces ${faces(on).length}, new blades ${newRibs.length}, structures ${cleared?.structures.length}; nearest post #${posts[0].id} ${posts[0].d.toFixed(2)} m`,
      );

      expect(moved.length).toBe(cells);
      expect(cells).toBeGreaterThan(100);
      expect(outside, 'ground changed outside `keep`').toEqual([]);
      expect(cross(w0), 'it was tilted').toBeGreaterThan(20);
      expect(cross(w1)).toBeLessThanOrEqual(6);
      // (no step at z -148 or z -100, nor anywhere between)
      expect(grade(w1)).toBeLessThanOrEqual(A.maxGrade + 0.04);
      expect(steep(h1), "camp 2's side path stays inside the bandit planner's 0.90 m / 1.5 m limit (<= 30 deg)").toBeLessThanOrEqual(30);

      expect(faces(on)).toEqual(faces(off));
      expect(newRibs).toEqual([]);
      expect(cleared?.structures).toEqual([]);
      const row = Math.ceil((-98 - t.originZ) / cs) * t.cols;
      expect(JSON.stringify(t.heights.slice(row)) === JSON.stringify(off.terrain.heights.slice(row)), 'the ground from z -98 on').toBe(true);
      expect(fence(off).length).toBeGreaterThan(1000);
      expect(fence(on) === fence(off), 'the curving fence and its camp').toBe(true);

      // (the Mechanics Lead's standing row + rise check)
      expect(posts.filter((q) => q.d < 3), 'posts and patrols within 3 m of an edited cell').toEqual([]);
      let maxUp = 0, maxUpAt = '';
      const raisedOverHalf: { x: number; z: number; dy: number }[] = [];
      for (const [qx, qz] of moved) {
        const dy = h1.height(qx, qz) - h0.height(qx, qz);
        if (dy > maxUp) { maxUp = dy; maxUpAt = `(${qx}, ${qz})`; }
        if (dy > 0.5) raisedOverHalf.push({ x: qx, z: qz, dy });
      }
      const wallBoxes = on.solids.filter((s) => s.tag === 'king-wall' || s.tag === 'sakura-toll-wall' || s.tag === 'sakura-hidden-fence').map((s) => s.box);
      const distBox = (x: number, z: number, b: { min: { x: number; z: number }; max: { x: number; z: number } }) =>
        Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
      const nearWall = raisedOverHalf.map((q) => ({ ...q, dWall: Math.min(...wallBoxes.map((wb) => distBox(q.x, q.z, wb))) }));
      console.log(`SAKURA BANK RISE seed ${seed}: maxUp +${maxUp.toFixed(2)} m at ${maxUpAt}; cells >+0.5 m: ${nearWall.length} (min dist to wall/fence: ${nearWall.length ? Math.min(...nearWall.map((q) => q.dWall)).toFixed(1) + ' m' : 'none'})`, nearWall.slice(0, 6).map((q) => `(${q.x},${q.z}) +${q.dy.toFixed(2)}m d=${q.dWall.toFixed(1)}m`).join(', '));
      expect(raisedOverHalf, 'no cell raised > 0.5 m near the King wall').toEqual([]);

      // (Sakura coder's pre-bank slope check: 0 cherries or undergrowth shifted outside our stretch, 0 trunks hanging/buried on it)
      const inStretch = (x: number, z: number) => x >= 55 && z >= -150 && z <= -98;
      const keyXZ = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
      const blossoms = (l: Level) => new Set(l.decor.filter((d) => d.kind === 'blossom' && !inStretch(d.pos.x, d.pos.z)).map((d) => keyXZ(d.pos.x, d.pos.z)));
      const bOff = blossoms(off), bOn = blossoms(on);
      const bGone = [...bOff].filter((k) => !bOn.has(k)), bNew = [...bOn].filter((k) => !bOff.has(k));
      const under = (l: Level) => new Set(l.decor.filter((d) => d.kind === 'grass' && d.tag !== 'sakura-bank' && !inStretch(d.pos.x, d.pos.z)).map((d) => keyXZ(d.pos.x, d.pos.z)));
      const uOff = under(off), uOn = under(on);
      const uGone = [...uOff].filter((k) => !uOn.has(k)), uNew = [...uOn].filter((k) => !uOff.has(k));
      const badTrunks = on.solids.filter((s) => s.tag === 'trunk' && inStretch((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)).filter((s) => {
        const mx = (s.box.min.x + s.box.max.x) / 2, mz = (s.box.min.z + s.box.max.z) / 2, gy = h1.height(mx, mz);
        return s.box.min.y > gy - 0.1 || s.box.min.y < gy - 1.2;
      });
      console.log(`SAKURA BANK WOOD seed ${seed}: outside stretch cherries gone=${bGone.length} new=${bNew.length}, undergrowth gone=${uGone.length} new=${uNew.length}, bad trunks on stretch=${badTrunks.length}`);
      expect(bGone, 'cherries gone outside stretch').toEqual([]);
      expect(bNew, 'cherries new outside stretch').toEqual([]);
      expect(uGone, 'undergrowth gone outside stretch').toEqual([]);
      expect(uNew, 'undergrowth new outside stretch').toEqual([]);
      expect(badTrunks.map((s) => s.id), 'hanging or buried trunks on stretch').toEqual([]);

      expect(bankDecor).toBeGreaterThan(10);
      expect(stones).toBeGreaterThan(0);
    }, 600_000);
});
