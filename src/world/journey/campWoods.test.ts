// THE WOODS BEHIND THE BANDIT CAMP (campWoods.ts) on the finished journey, built with the woods off and on: they only add; the
// stair, its watch, the round rocks and the four areas the Movement Audit keeps clear stay clear; no trunk is a way up; the growth
// is dense; and a real player can push through it. Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { DENSE_FULL_DEPTH, denseDepth, denseShare } from '../../mechanics/shared/growth';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { LEG_BUDGET, legBudgetProblems } from '../relief';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { CAMP_WOODS, CAMP_WOODS_ON, inCampWoods } from './campWoods';
import { longForm } from './mode';
import { CLEAR_CROWNS_ON } from './sakuraBlend';
import { expectCaught, lateOwn, within, without } from './latePieces.testkit';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
type Solid = Level['solids'][number];
type Rect = { x0: number; z0: number; x1: number; z1: number };
const mid = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
const toRect = (x: number, z: number, r: Rect) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const gap = (a: Solid, b: Solid) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, 0, b.box.min.x - a.box.max.x), Math.max(a.box.min.z - b.box.max.z, 0, b.box.min.z - a.box.max.z));

/** the Movement Audit's route over the King's seal (Phase only today): nothing solid may stand in it */
const KEEP: Record<string, Rect> = {
  'the take-off on the fort': { x0: -24, z0: -128.5, x1: -11.5, z1: -118 },
  'the flight': { x0: -30, z0: -118, x1: -14, z1: -103 },
  'the shelf': { x0: -30, z0: -103, x1: -18, z1: -96 },
  'the way down': { x0: -46, z0: -92, x1: -26, z1: -84 },
};
const PARAPET: Rect = { x0: -24, z0: -162, x1: -22, z1: -118 };
const SHELF_Y = 16.5;

function build(seed: number) {
  // (without the rule that no cane stands in a cherry's crown: these cherries clear a cane or two just outside their wood, and that rule has a test of its own, sakuraBlend.test.ts)
  // (and without the campfire's clearing, which plants a wood of its own in this one's place: campfire.test.ts)
  const crowns = CLEAR_CROWNS_ON.on, fire = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
  let off: Level, on: Level;
  try {
    CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = CLEAR_CROWNS_ON.on = CAMP_WOODS_ON.on = false;
    off = buildJourney(seed);
    CAMP_WOODS_ON.on = true;
    on = buildJourney(seed);
  } finally {
    CAMP_WOODS_ON.on = true;
    CLEAR_CROWNS_ON.on = crowns;
    [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = fire;
  }
  // (its own pieces by the ids it was given, not by being last: other plantings are built after it — latePieces.testkit.ts)
  const ids = lateOwn(on, (q) => q.decor.some((d) => d.tag === 'camp-woods'), 'camp woods');
  return { off, on, ids, trunks: on.solids.filter((q) => within(q, ids.solids)), plants: on.decor.filter((q) => within(q, ids.decor)), growth: on.zones.filter((q) => within(q, ids.zones)) };
}

for (const seed of SEEDS)
  describe(`the woods behind the bandit camp, seed ${seed}`, () => {
    let b: ReturnType<typeof build>;
    beforeAll(() => {
      b = build(seed);
    }, T);

    it('only adds: everything already built is as it was, ids and all, and no enemy joins', () => {
      expect(without(b.on.solids, b.ids.solids)).toEqual(b.off.solids);
      expect(without(b.on.decor, b.ids.decor)).toEqual(b.off.decor);
      expect(without(b.on.zones, b.ids.zones)).toEqual(b.off.zones);
      expect(b.on.spawns).toEqual(b.off.spawns);
      expect(b.on.checkpoints).toEqual(b.off.checkpoints);
      expect([...b.on.terrain.heights]).toEqual([...b.off.terrain.heights]);
    }, T);

    it('stands as planted: one of its trunks deleted, moved or made lower is caught', () => expectCaught(b.on, b.ids));

    it('stays inside the budgets, and is a wood', () => {
      const canes = b.plants.filter((d) => d.kind === 'bamboo').length;
      const leg1 = (l: Level) => ({ decor: l.decor.filter((d) => d.leg === 1).length, canes: l.decor.filter((d) => d.leg === 1 && d.kind === 'bamboo').length, solids: l.solids.filter((s) => s.leg === 1).length, zones: l.zones.filter((z) => z.leg === 1).length });
      console.log(`CAMP WOODS seed ${seed}: ${b.trunks.length} cherries, ${canes} canes, ${b.plants.length - canes - b.trunks.length} undergrowth, ${b.growth.length} zones; leg 1 ${JSON.stringify(leg1(b.off))} → ${JSON.stringify(leg1(b.on))}; map ${b.off.decor.length} → ${b.on.decor.length} decor (≤ ${LEG_BUDGET.map.decor})`);
      expect(legBudgetProblems(b.on)).toEqual(legBudgetProblems(b.off));
      expect(b.trunks.length).toBeGreaterThan(35);
      expect(canes).toBeGreaterThan(300);
    }, T);

    it('every solid it adds is a round, unclimbable cherry trunk, with room for a body beside every other solid', () => {
      for (const t of b.trunks) {
        expect(t).toMatchObject({ tag: 'trunk', shape: 'cylinder', material: 'wood', climbable: false });
        const m = mid(t);
        const tight = b.on.solids.filter((s) => s !== t && s.box.max.y > t.box.min.y + 0.6 + 1.2 && s.box.min.y < t.box.max.y && gap(s, t) < 1.4);
        expect(tight.map((s) => `${s.tag} ${s.id} ${gap(s, t).toFixed(2)} m from the trunk at (${m.x.toFixed(1)}, ${m.z.toFixed(1)})`)).toEqual([]);
      }
    }, T);

    it("gives no way up: clear of the seal's route, 12 m from the parapet, tops below the shelf", () => {
      for (const t of b.trunks) {
        const m = mid(t);
        for (const [name, r] of Object.entries(KEEP)) expect(toRect(m.x, m.z, r), `trunk ${t.id} to ${name}`).toBeGreaterThan(12);
        expect(toRect(m.x, m.z, PARAPET), `trunk ${t.id} to the west parapet`).toBeGreaterThanOrEqual(12 - 0.35);
        expect(t.box.max.y, `trunk ${t.id}'s top`).toBeLessThan(SHELF_Y);
      }
    }, T);

    it('no trunk stands within 3 m plus its radius of the shelf beyond the seal, or of its crest', () => {
      const S = CAMP_WOODS.shelf, near: string[] = [], physics = new PhysicsWorld(b.on);
      for (const t of b.trunks) {
        const x = (t.box.min.x + t.box.max.x) / 2, z = (t.box.min.z + t.box.max.z) / 2, m = S.off + (t.box.max.x - t.box.min.x) / 2;
        for (let u = -m; u <= m; u += 0.25) for (let v = -m; v <= m; v += 0.25)
          if (Math.hypot(u, v) <= m && x + u >= S.x0 && x + u <= S.x1 && z + v >= S.z0 && z + v <= S.z1 && physics.terrain.height(x + u, z + v) > S.y) near.push(`${t.id} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
      expect([...new Set(near)]).toEqual([]);
    });

    it('no trunk can be stood on or held', () => {
      expect(b.trunks.filter((t) => t.slideTop !== true || t.climbable !== false)).toEqual([]);
    });

    it('no trunk stands within 3 m plus its radius of a line that contains him (one there could shed him over the edge)', () => {
      const { containD, grid: g } = JOURNEY_PARTS.get(b.on)!.ctx.info;
      const at = (x: number, z: number) => { const c = Math.floor((x - g.originX) / g.cellSize), r = Math.floor((z - g.originZ) / g.cellSize); return Math.min(...[0, 1].flatMap((i) => [0, 1].map((j) => containD[(r + j) * g.cols + c + i]))); };
      const near = b.trunks.map((t) => { const x = (t.box.min.x + t.box.max.x) / 2, z = (t.box.min.z + t.box.max.z) / 2, r = (t.box.max.x - t.box.min.x) / 2; return { at: `(${x.toFixed(1)}, ${z.toFixed(1)})`, d: at(x, z), need: 3 + r }; });
      console.log(`CAMP WOODS seed ${seed}: nearest trunk to a containing line ${Math.min(...near.map((n) => n.d)).toFixed(1)} m; closer than 3 m + its radius: ${near.filter((n) => n.d < n.need).length} of ${near.length}`);
      expect(near.filter((n) => n.d < n.need)).toEqual([]);
    }, T);

    it('the growth is dense, and its edge stays 8 m from the stair, its landing and the watchmen', () => {
      expect(b.growth.length).toBeGreaterThan(5);
      const watch = b.on.spawns.enemies.filter((e) => e.id === 119 || e.id === 120).flatMap((e) => [e.pos, ...(e.patrol ?? [])]);
      expect(watch.length).toBeGreaterThanOrEqual(3);
      for (const z of b.growth) {
        expect(z).toMatchObject({ kind: 'thicket', dense: true });
        const r = { x0: z.box.min.x, z0: z.box.min.z, x1: z.box.max.x, z1: z.box.max.z };
        for (const p of [{ x: -38, z: -114 }, { x: -38, z: -119.5 }, ...watch]) expect(toRect(p.x, p.z, r), `zone ${z.id} to (${p.x}, ${p.z})`).toBeGreaterThanOrEqual(8);
      }
      const canes = b.plants.filter((d) => d.kind === 'bamboo');
      const held = canes.filter((d) => b.growth.some((z) => d.pos.x >= z.box.min.x && d.pos.x <= z.box.max.x && d.pos.z >= z.box.min.z && d.pos.z <= z.box.max.z && d.pos.y >= z.box.min.y && d.pos.y <= z.box.max.y));
      expect(held.length / canes.length, 'canes standing in the dense growth').toBeGreaterThan(0.6);
    }, T);

    it('the growth slows him wherever he stands in it, and at the top of his highest jump', () => {
      const physics = new PhysicsWorld(b.on), ctx = { level: b.on, physics };
      const share = (up: number) => {
        const all: number[] = [];
        for (let x = CAMP_WOODS.box.x0 + 2.5; x < CAMP_WOODS.box.x1; x++)
          for (let z = CAMP_WOODS.box.z0 + 2.5; z < CAMP_WOODS.box.z1; z++) {
            const slope = physics.terrain.slopeDeg(x, z);
            if (slope < CAMP_WOODS.slope && inCampWoods(x, z, slope)) all.push(denseShare(denseDepth(ctx, { x, y: physics.terrainHeight(x, z) + up, z })));
          }
        return all.reduce((p, q) => p + q, 0) / all.length;
      };
      const [stood, jumped] = [share(0.02), share(3.85)];
      console.log(`CAMP WOODS seed ${seed}: ${b.growth.length} zones give ${(stood * 100).toFixed(0)} % of the slow-down standing, ${(jumped * 100).toFixed(0)} % at the top of a jump`);
      expect(stood).toBeGreaterThan(0.85);
      expect(jumped).toBeGreaterThan(0.85);
      // (the Lead's two rules for any dense thicket: its top 8 m over the ground everywhere, and no seam: full depth wherever the wood's
      // own shape lets him stand 3 m from every edge)
      for (const z of b.growth) for (let x = z.box.min.x + 0.5; x < z.box.max.x; x += 2) for (let q = z.box.min.z + 0.5; q < z.box.max.z; q += 2) if (physics.terrain.slopeDeg(x, q) < CAMP_WOODS.slope) expect(z.box.max.y - physics.terrainHeight(x, q), `zone ${z.id} over (${x}, ${q})`).toBeGreaterThanOrEqual(8);
      const deep = (x: number, z: number) => [-3, -1.5, 0, 1.5, 3].every((u) => [-3, -1.5, 0, 1.5, 3].every((v) => inCampWoods(x + u, z + v, 0)));
      let full = 0, all = 0;
      for (let x = CAMP_WOODS.box.x0 + 0.5; x < CAMP_WOODS.box.x1; x++)
        for (let z = CAMP_WOODS.box.z0 + 0.5; z < CAMP_WOODS.box.z1; z++) {
          if (!inCampWoods(x, z, physics.terrain.slopeDeg(x, z))) continue;
          const d = denseDepth(ctx, { x, y: physics.terrainHeight(x, z) + 0.02, z });
          all++;
          if (d >= DENSE_FULL_DEPTH) full++;
          if (deep(x, z)) expect(d, `(${x}, ${z}) in the middle of the growth`).toBeGreaterThanOrEqual(DENSE_FULL_DEPTH - 0.05);
        }
      console.log(`CAMP WOODS seed ${seed}: ${((full / all) * 100).toFixed(0)} % of the wood at full effect`);
      expect(full / all).toBeGreaterThan(2 / 3);
    }, T);

    it('a real player sprinting and leaping into it is down to a slow run, in the air too', () => {
      const rows: string[] = [];
      for (const [from, yaw] of [[[-43, -131], -Math.PI / 2], [[-60, -121.5], Math.PI], [[-43, -138], -Math.PI / 2]] as [[number, number], number][])
        for (const beat of [0, 24, 40]) {
          const sim = new Sim(b.on);
          const p = createPlayer({ spawn: { x: from[0], y: sim.physics.groundHeight(from[0], from[1]).y, z: from[1] }, yaw });
          sim.add(p);
          const at: { x: number; z: number; deep: boolean }[] = [];
          for (let i = 0; i < 60 * 7; i++) {
            const pressed: Action[] = beat ? (i % beat === 0 || i % beat === 12 ? ['jump'] : i % beat === 20 ? ['dodge'] : []) : [];
            sim.step(inp({ yaw, down: ['forward', 'sprint', ...(beat ? (['jump'] as const) : [])], pressed }), FIXED_DT);
            at.push({ x: p.pos.x, z: p.pos.z, deep: denseShare(denseDepth({ level: b.on, physics: sim.physics }, p.pos)) > 0 });
          }
          // (his fastest second, once he has been in the growth for one and a half)
          let best = 0, inside = 0;
          for (let i = 0; i < at.length - 60; i++) {
            inside = at[i].deep ? inside + 1 : 0;
            if (inside > 90 && at.slice(i, i + 60).every((q) => q.deep)) best = Math.max(best, Math.hypot(at[i + 60].x - at[i].x, at[i + 60].z - at[i].z));
          }
          rows.push(`${from} ${beat ? `leaping every ${beat}` : 'running'}: ${best.toFixed(1)} m/s`);
          expect(best, rows.at(-1)).toBeLessThan(6);
        }
      console.log(`CAMP WOODS seed ${seed}, his fastest second inside: ${rows.join(' | ')}`);
    }, T);

    it('changes no line of sight of the archer over the stair', () => {
      const e = b.on.spawns.enemies.find((q) => q.id === 124)!;
      const [off, on] = [new PhysicsWorld(b.off), new PhysicsWorld(b.on)];
      const eye = { x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z };
      const changed: string[] = [];
      for (let x = -48; x <= -10; x += 1)
        for (let z = -122; z <= -92; z += 1) {
          const at = { x, y: off.terrainHeight(x, z) + 1.2, z };
          if (off.lineOfSight(eye, at) !== on.lineOfSight(eye, at)) changed.push(`(${x}, ${z})`);
        }
      expect(changed).toEqual([]);
    }, T);

    it('a real player can push in from the flat and out again, never held', () => {
      for (const [from, yaw] of [[[-43, -131], -Math.PI / 2], [[-60, -121.5], Math.PI], [[-80, -132], Math.PI / 2]] as [[number, number], number][]) {
        const sim = new Sim(b.on);
        const p = createPlayer({ spawn: { x: from[0], y: sim.physics.groundHeight(from[0], from[1]).y, z: from[1] }, yaw });
        sim.add(p);
        let best = 0;
        for (let i = 0; i < 60 * 9; i++) {
          // (straight on, leaning round whatever stands in the way, as a player does)
          const lean = i % 90 > 60 ? (Math.floor(i / 90) % 2 ? 0.7 : -0.7) : 0;
          sim.step(inp({ yaw: yaw + lean, down: ['forward'] }), FIXED_DT);
          best = Math.max(best, Math.hypot(p.pos.x - from[0], p.pos.z - from[1]));
        }
        expect(best, `from (${from}) at yaw ${yaw.toFixed(2)}`).toBeGreaterThan(12);
      }
    }, T);
  });
