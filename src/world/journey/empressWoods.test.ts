// THE WOODS ROUND THE DRAGON EMPRESS's CASTLE (empressWoods.ts) on the finished journey, built with the woods off and on: they only add;
// the road, her first sight, the trail and the glade stay open; no trunk is a way over her walls, up the cliff or out of the level; the
// growth is dense and cutting through it is slower than the road. Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { denseDepth, denseShare } from '../../mechanics/shared/growth';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { legBudgetProblems } from '../relief';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { DEN_WAY_ON, EMPRESS_WOODS, EMPRESS_WOODS_ON, EMPRESS_WOODS_TAG, empressOpen, inCrownLane } from './empressWoods';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { lateFaults, lateOwn, within, without } from './latePieces.testkit';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
type Solid = Level['solids'][number];
const mid = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, 0, b.box.min.x - a.box.max.x), Math.max(a.box.min.z - b.box.max.z, 0, b.box.min.z - a.box.max.z));

function build(seed: number) {
  // (without the lanterns' bodies on both sides: they come last of all and take their lanterns' numbers; lanternBodies.test.ts)
  EMPRESS_WOODS_ON.on = LANTERN_BODIES_ON.on = false;
  let off: Level, on: Level, t0: number;
  try {
    off = buildJourney(seed);
    EMPRESS_WOODS_ON.on = true;
    t0 = performance.now();
    on = buildJourney(seed);
  } finally { EMPRESS_WOODS_ON.on = LANTERN_BODIES_ON.on = true; }
  const ms = performance.now() - t0;
  // (its own pieces by the ids it was given: the stream bridge's are built after it)
  const own = lateOwn(on, (q) => q.decor.some((d) => d.tag === EMPRESS_WOODS_TAG) && !q.checks.den, 'empress woods');
  return { off, on, ms, own, trunks: on.solids.filter((q) => within(q, own.solids)), plants: on.decor.filter((q) => within(q, own.decor)), growth: on.zones.filter((q) => within(q, own.zones)) };
}

for (const seed of SEEDS)
  describe(`the woods round the Empress's castle, seed ${seed}`, () => {
    let b: ReturnType<typeof build>;
    beforeAll(() => { b = build(seed); }, T);

    it('only adds: everything already built is as it was, ids and all; inside the budgets; and it is a thick wood', () => {
      const trees = b.plants.filter((d) => d.kind === 'maple');
      const leg2 = (l: Level) => `${l.decor.filter((d) => d.leg === 2).length} decor, ${l.solids.filter((s) => s.leg === 2).length} solids, ${l.zones.filter((z) => z.leg === 2).length} zones`;
      console.log(`EMPRESS WOODS seed ${seed}: ${trees.length} summer trees, ${b.plants.length - trees.length} undergrowth, ${b.growth.length} zones; leg 2: ${leg2(b.off)} → ${leg2(b.on)}; the whole journey builds in ${b.ms.toFixed(0)} ms`);
      expect(without(b.on.solids, b.own.solids)).toEqual(b.off.solids);
      expect(without(b.on.decor, b.own.decor)).toEqual(b.off.decor);
      expect(without(b.on.zones, b.own.zones)).toEqual(b.off.zones);
      expect(lateFaults(b.on, b.own)).toEqual([]);
      // (and EVERY field of the level, without rounding, any added later too: with its own pieces taken out it is the level without the woods — Sol)
      const bare: Level = { ...b.on, solids: without(b.on.solids, b.own.solids), decor: without(b.on.decor, b.own.decor), zones: without(b.on.zones, b.own.zones) };
      expect(inShort(levelDiff(b.off, bare))).toEqual([]);
      // its own: trunks and plants with its tags or leg 2's undergrowth, dense growth; nothing else
      const kinds = (v: { kind?: string; tag?: string }[]) => [...new Set(v.map((q) => `${q.kind ?? ''} ${q.tag ?? ''}`.trim()))].sort();
      console.log(`EMPRESS WOODS seed ${seed} own: solids ${kinds(b.trunks).join(', ')}; decor ${kinds(b.plants).join(', ')}; zones ${kinds(b.growth).join(', ')}`);
      expect(kinds(b.trunks)).toEqual(['trunk']);
      expect(kinds(b.plants)).toEqual(['grass fern', 'grass shrub', `maple ${EMPRESS_WOODS_TAG}`]);
      expect(legBudgetProblems(b.on)).toEqual(legBudgetProblems(b.off));
      expect(trees.length).toBeGreaterThan(150); // (the approved look: 160 … 169 on seeds 1–3)
      expect(trees.length).toBe(b.trunks.length);
    }, T);

    it('every solid is a round trunk nobody can stand on, hold or climb, with room for a body beside every other solid', () => {
      const tight: string[] = [];
      for (const t of b.trunks) {
        expect(t).toMatchObject({ tag: 'trunk', shape: 'cylinder', material: 'wood', climbable: false, slideTop: true });
        const m = mid(t);
        for (const s of b.on.solids) if (s !== t && s.box.max.y > t.box.min.y + 1.8 && s.box.min.y < t.box.max.y && gap(s, t) < 1.4) tight.push(`${s.tag} ${s.id} ${gap(s, t).toFixed(2)} m from the trunk at (${m.x.toFixed(1)}, ${m.z.toFixed(1)})`);
      }
      expect(tight).toEqual([]);
    }, T);

    it('no trunk helps him over: 4 m off her walls, its top 8.2 m under theirs, 3 m off every line that contains him, below the cliff', () => {
      const F = b.on.forts.find((f) => f.id === 2)!;
      const walls = b.on.solids.filter((s) => s.box.max.y > F.bounds.min.y + 9 && s.tag !== 'trunk' && s.box.max.x > F.bounds.min.x - 8 && s.box.min.x < F.bounds.max.x + 12 && s.box.max.z > F.bounds.min.z - 6 && s.box.min.z < F.bounds.max.z + 14);
      expect(walls.length).toBeGreaterThan(6);
      const low = Math.min(...walls.map((s) => s.box.max.y));
      const { containD, grid: g } = JOURNEY_PARTS.get(b.on)!.ctx.info;
      const edge = (x: number, z: number) => { const c = Math.floor((x - g.originX) / g.cellSize), r = Math.floor((z - g.originZ) / g.cellSize); return Math.min(...[0, 1].flatMap((i) => [0, 1].map((j) => containD[(r + j) * g.cols + c + i]))); };
      const bad: string[] = [];
      for (const t of b.trunks) {
        const m = mid(t), r = (t.box.max.x - t.box.min.x) / 2;
        const w = Math.min(...walls.map((s) => gap(s, t)));
        if (w < EMPRESS_WOODS.walls - r) bad.push(`(${m.x.toFixed(1)}, ${m.z.toFixed(1)}): ${w.toFixed(1)} m off her walls`);
        if (w < 14 && t.box.max.y > low - 8.2) bad.push(`(${m.x.toFixed(1)}, ${m.z.toFixed(1)}): its top ${t.box.max.y.toFixed(1)}, her lowest wall ${low.toFixed(1)}`);
        if (edge(m.x, m.z) < EMPRESS_WOODS.contain + r) bad.push(`(${m.x.toFixed(1)}, ${m.z.toFixed(1)}): ${edge(m.x, m.z).toFixed(1)} m off a containing line`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('the road, her first sight, the trail, the glade and the shrine stay open: no tree, no growth', () => {
      const bad: string[] = [];
      for (const d of b.plants) if (empressOpen(d.pos.x, d.pos.z)) bad.push(`${d.kind} (${d.pos.x}, ${d.pos.z})`);
      for (const z of b.growth) for (let x = z.box.min.x + 0.25; x < z.box.max.x; x += 0.5) for (let q = z.box.min.z + 0.25; q < z.box.max.z; q += 0.5) if (empressOpen(x, q)) { bad.push(`growth ${z.id} at (${x}, ${q})`); break; }
      expect(bad.slice(0, 12)).toEqual([]);
      const shrine = b.on.checkpoints.find((c) => c.name === 'Spur shrine')!.pos;
      for (const z of b.growth) expect(Math.hypot(Math.max(z.box.min.x - shrine.x, 0, shrine.x - z.box.max.x), Math.max(z.box.min.z - shrine.z, 0, shrine.z - z.box.max.z))).toBeGreaterThan(8);
    }, T);

    it('from the road and the torii nothing new stands before her gate', () => {
      const ph = new PhysicsWorld(b.on), G = b.on.forts.find((f) => f.id === 2)!.gate!;
      const at = { x: (G.min.x + G.max.x) / 2, y: G.min.y + 2, z: G.min.z - 0.2 };
      for (const [x, z] of [[-21, 182], [-20, 186], [-24, 193], [-20, 200]]) {
        const y = ph.groundHeight(x, z).y + 2.6;
        const near = b.plants.filter((d) => d.kind === 'maple' && d.pos.z > z && d.pos.z < at.z).map((d) => { const t = (d.pos.z - z) / (at.z - z); return { d, off: Math.abs(x + (at.x - x) * t - d.pos.x) }; }).filter((q) => q.off < 6);
        expect(near.map((q) => `(${q.d.pos.x}, ${q.d.pos.z}) ${q.off.toFixed(1)} m off the line from (${x}, ${z}), eye ${y.toFixed(1)}`)).toEqual([]);
      }
    }, T);

    it('the camera, 7 m behind him anywhere on the road before the torii, sees her whole front: no crown in between', () => {
      const F = b.on.forts.find((f) => f.id === 2)!.bounds;
      const front = { x0: F.min.x, x1: F.max.x, z: F.min.z };
      const bad: string[] = [];
      for (const [px, pz] of [[-21, 182], [-20, 186], [-24, 178], [-30, 180], [-20, 192]]) {
        const [gx, gz] = [(front.x0 + front.x1) / 2 - px, front.z - pz], l = Math.hypot(gx, gz);
        const eye = { x: px - (gx / l) * 7, z: pz - (gz / l) * 7 };
        for (const d of b.plants) if (d.kind === 'maple' && d.pos.z > eye.z - 1 && d.pos.z < front.z) {
          const t = Math.max(0, (d.pos.z - eye.z) / (front.z - eye.z));
          const [lo, hi] = [eye.x + (front.x0 - eye.x) * t, eye.x + (front.x1 - eye.x) * t];
          const off = Math.max(lo - d.pos.x, d.pos.x - hi, 0);
          if (off < 3) bad.push(`(${d.pos.x}, ${d.pos.z}): ${off.toFixed(1)} m from the view of the eye at (${eye.x.toFixed(1)}, ${eye.z.toFixed(1)})`);
        }
      }
      expect(bad).toEqual([]);
      const him = { x: -21, y: new PhysicsWorld(b.on).groundHeight(-21, 182).y, z: 182 };
      expect(denseDepth({ level: b.on, physics: new PhysicsWorld(b.on) }, him), "open lawn before the torii").toBe(0);
    }, T);

    it('from his spot before the torii and from where the trail begins, no new tree hides the great crown over the glade', () => {
      const ph = new PhysicsWorld(b.on), h = (x: number, z: number) => ph.terrain.height(x, z);
      const inIt = (l: Level['decor']) => l.filter((d) => d.kind === 'maple' && inCrownLane(h, d.pos.x, d.pos.y, d.pos.z, d.scale ?? 1)).map((d) => `#${d.id} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) ${d.tag ?? ''}`);
      expect(inIt(b.plants)).toEqual([]);
      const [gx, gz] = EMPRESS_WOODS.glade.at;
      console.log(`EMPRESS WOODS seed ${seed}: older maples in the lane to the glade: ${inIt(b.off.decor.filter((d) => (d.scale ?? 1) > 0.7 && Math.hypot(d.pos.x - gx, d.pos.z - gz) > 11)).join(', ') || 'none'}`);
      if (seed === 1) {
        const trees = b.plants.filter((d) => d.kind === 'maple');
        for (const { from: [fx, fz], to: [tx, tz] } of EMPRESS_WOODS.bendMoves) {
          expect(trees.some((d) => Math.hypot(d.pos.x - fx, d.pos.z - fz) < 0.5), `old bend tree (${fx}, ${fz}) cleared`).toBe(false);
          if (!DEN_WAY_ON.on) {
            const moved = trees.find((d) => Math.hypot(d.pos.x - tx, d.pos.z - tz) < 0.05);
            expect(moved, `moved bend tree at (${tx}, ${tz})`).toBeDefined();
            expect(b.trunks.some((s) => Math.hypot(mid(s).x - tx, mid(s).z - tz) < 0.05), `moved trunk at (${tx}, ${tz})`).toBe(true);
          }
        }
      }
    }, T);

    it('where the growth slows him something grows, and beside the road, the trail and the glade the ground is as open as it looks', () => {
      const physics = new PhysicsWorld(b.on), ctx = { level: b.on, physics };
      const green = b.on.decor.filter((d) => (d.kind === 'grass' || d.kind === 'maple' || d.kind === 'pine') && d.leg !== 4);
      let deep = 0, bare = 0;
      const slowed: string[] = [];
      for (const a of EMPRESS_WOODS.areas) for (let x = a.x0 + 0.5; x < a.x1; x += 1) for (let z = a.z0 + 0.5; z < a.z1; z += 1) {
        const y = physics.terrain.height(x, z);
        const s = denseShare(denseDepth(ctx, { x, y, z }));
        if (s > 0 && empressOpen(x, z, 1.5)) slowed.push(`(${x}, ${z})`);
        if (s < 0.5 || physics.terrain.slopeDeg(x, z) > EMPRESS_WOODS.slope) continue;
        deep++;
        if (!green.some((d) => Math.abs(d.pos.x - x) < 3.4 && Math.abs(d.pos.z - z) < 3.4 && Math.hypot(d.pos.x - x, d.pos.z - z) < 3.4)) bare++;
      }
      console.log(`EMPRESS WOODS seed ${seed}: ${deep} m² slow him by half or more, ${((bare / deep) * 100).toFixed(1)} % of it with nothing growing within 3.4 m; slowed beside the open ground: ${slowed.length}`);
      expect(slowed.slice(0, 8)).toEqual([]);
      expect(bare / deep).toBeLessThan(0.08);
    }, T);

    it('the growth slows him where he stands in it, and at the top of a jump', () => {
      const physics = new PhysicsWorld(b.on), ctx = { level: b.on, physics };
      const share = (up: number) => {
        const all: number[] = [];
        for (const z of b.growth) for (let x = z.box.min.x + 0.5; x < z.box.max.x; x += 1.5) for (let q = z.box.min.z + 0.5; q < z.box.max.z; q += 1.5) if (physics.terrain.slopeDeg(x, q) < EMPRESS_WOODS.slope) all.push(denseShare(denseDepth(ctx, { x, y: physics.terrainHeight(x, q) + up, z: q })));
        return all.reduce((p, q) => p + q, 0) / all.length;
      };
      const [stood, jumped] = [share(0.02), share(3.85)];
      console.log(`EMPRESS WOODS seed ${seed}: ${(stood * 100).toFixed(0)} % of the slow-down standing, ${(jumped * 100).toFixed(0)} % at the top of a jump`);
      expect(stood).toBeGreaterThan(0.8);
      expect(jumped).toBeGreaterThan(0.75);
    }, T);
  });
