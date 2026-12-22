// THE WOODS BEHIND THE BANDIT CAMP (campWoods.ts) on the finished journey, built with the woods off and on: they only add; the
// stair, its watch, the round rocks and the four areas the Movement Audit keeps clear stay clear; no trunk is a way up; the growth
// is dense; and a real player can push through it. Seeds 1–3; 1–12 in the long form (`JOURNEY_LONG=1`).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { LEG_BUDGET, legBudgetProblems } from '../relief';
import { CAMP_WOODS_ON } from './campWoods';
import { longForm } from './mode';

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
  CAMP_WOODS_ON.on = false;
  let off: Level;
  try {
    off = buildJourney(seed);
  } finally {
    CAMP_WOODS_ON.on = true;
  }
  const on = buildJourney(seed);
  const n = { solids: off.solids.length, decor: off.decor.length, zones: off.zones.length };
  return { off, on, n, trunks: on.solids.slice(n.solids), plants: on.decor.slice(n.decor), growth: on.zones.slice(n.zones) };
}

for (const seed of SEEDS)
  describe(`the woods behind the bandit camp, seed ${seed}`, () => {
    let b: ReturnType<typeof build>;
    beforeAll(() => {
      b = build(seed);
    }, T);

    it('only adds: everything already built is as it was, ids and all, and no enemy joins', () => {
      expect(b.on.solids.slice(0, b.n.solids)).toEqual(b.off.solids);
      expect(b.on.decor.slice(0, b.n.decor)).toEqual(b.off.decor);
      expect(b.on.zones.slice(0, b.n.zones)).toEqual(b.off.zones);
      expect(b.on.spawns).toEqual(b.off.spawns);
      expect(b.on.checkpoints).toEqual(b.off.checkpoints);
      expect([...b.on.terrain.heights]).toEqual([...b.off.terrain.heights]);
    }, T);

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
