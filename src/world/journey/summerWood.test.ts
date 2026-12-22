// THE SUMMER WOOD (summerWood.ts): a body passes between any two trunks and stands on none; the growth keeps off the road, the
// clearings and the shrines; and the quickest way on the map from the red gate's landing to the bridge is the road.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD, SUMMER_WOOD_DENSE, SUMMER_WOOD_ON } from './summerWood';

const OUT = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
const far = (x: number, z: number) => Math.min(...OUT.map(([a, b]) => Math.hypot(a - x, b - z)));
/** THE REAL PLAYER holds forward and sprint along `pts`, nobody about: seconds, or why he did not arrive. (As farBank.test.ts.) */
function sprint(L: Level, pts: readonly (readonly [number, number])[]): { t: number; failed: string | null } {
  const sim = new Sim(L);
  const [x, z] = pts[0];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
  let [failed, i, leg, n] = [null as string | null, 1, 0, 0];
  const at = () => `at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), before point ${i} of ${pts.length - 1}`;
  sim.events.on('playerDied', () => { failed ??= `died ${at()}`; });
  sim.events.on('playerReturned', (e) => { failed ??= `put back (${e.reason}) ${at()}`; });
  for (; i < pts.length && !failed; n++) {
    if (n >= 60 * 120) { failed = `not there after 120 s ${at()}`; break; }
    const [dx, dz] = [pts[i][0] - p.pos.x, pts[i][1] - p.pos.z];
    if (Math.hypot(dx, dz) < 1.8) { i++; leg = 0; continue; }
    if (++leg > 60 * 12) { failed = `stuck 12 s ${at()}`; break; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = n * FIXED_DT;
    if (leg % 90 === 60) inp.pressed.jump = inp.down.jump = true;
    if (leg % 180 > 120) inp.move = { x: leg % 360 > 180 ? 0.8 : -0.8, y: 0.6 };
    sim.step(inp, FIXED_DT);
  }
  return { t: n * FIXED_DT, failed };
}

for (const seed of [1, 8])
  describe(`the summer wood, seed ${seed}`, () => {
    it('trees, growth and the way through', () => {
      SUMMER_TOWN_ON.on = SUMMER_WOOD_ON.on = FALLS_HILL_ON.on = RING_GROUND_ON.on = true;
      const l = buildJourney(seed);
      const sim = new Sim(l);
      const trunks = l.solids.filter((s) => s.tag === 'trunk' && s.slideTop && s.box.max.z > SUMMER_WOOD.z0 && s.box.min.z < SUMMER_WOOD.z1 && s.box.min.x < -10 && s.box.max.x > -75)
        .map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, r: (s.box.max.x - s.box.min.x) / 2 }));
      const tight = trunks.filter((a, i) => trunks.some((b, j) => j > i && Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r < 1.55));
      const depth = (x: number, z: number) => denseDepth(sim, { x, y: sim.physics.groundHeight(x, z).y, z });
      const onRoad = OUT.filter(([x, z]) => depth(x, z) > 0);
      const zones = l.zones.filter((z) => z.tag === 'summer-wood');
      const low = zones.filter((z) => { for (let x = z.box.min.x; x <= z.box.max.x; x++) for (let q = z.box.min.z; q <= z.box.max.z; q++) if (z.box.max.y - sim.physics.terrainHeight(x, q) < 7.99) return true; return false; });
      const shrines = l.checkpoints.filter((c) => c.shrine && c.pos.z > -20 && c.pos.z < 140 && depth(c.pos.x, c.pos.z) > 0);
      const map = quickMap(sim, { x0: -95, z0: -20, x1: 30, z1: 145 });
      const from = OUT.find(([, z]) => z > -9)!;
      const to = OUT[OUT.length - 1];
      const road = quickWay(map, from, to, { blocked: (x, z) => far(x, z) > 3 });
      const any = quickWay(map, from, to);
      console.log(`SUMMER WOOD seed ${seed}: ${trunks.length} trunks, ${tight.length} pairs too close; ${zones.length} boxes; road ${road?.secs.toFixed(1)} s, quickest anywhere ${any?.secs.toFixed(1)} s: ${wayText(any)}`);
      // the true times, from the red gate to the bridge's foot: the trail; the quickest line that leaves it for the wood; and up the river
      const ends = (x: number, z: number, m: number) => Math.hypot(x - from[0], z - from[1]) < m || Math.hypot(x - to[0], z - to[1]) < m;
      const wet = (x: number, z: number) => !!sim.physics.waterAt(x, z);
      const lines = {
        trail: OUT.filter(([, z], k) => OUT.indexOf(from) <= k && z > -9.5),
        wood: quickWay(map, from, to, { blocked: (x, z) => !ends(x, z, 6) && (far(x, z) < 2.6 && Math.abs(x - from[0] - ((to[0] - from[0]) * (z - from[1])) / (to[1] - from[1])) > 6 || wet(x, z)) })?.path ?? null,
        river: quickWay(map, from, to, { blocked: (x, z) => !ends(x, z, 6) && !wet(x, z) && z > 45 && z < 128 })?.path ?? null,
      };
      const bare = structuredClone(l);
      bare.spawns.enemies = [];
      const run = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v ? sprint(bare, v.filter((_, i) => i % 3 === 0 || i === v.length - 1)) : { t: NaN, failed: 'no way on foot' }]));
      console.log(`SUMMER WOOD real player, seed ${seed}: ${Object.entries(run).map(([k, v]) => `${k} ${v.failed ? `not there: ${v.failed}` : `${v.t.toFixed(1)} s`}`).join('; ')}`);
      expect(zones.length).toBe(SUMMER_WOOD_DENSE.length + SUMMER_WOOD.reeds.beds.length);
      expect(trunks.length).toBeGreaterThan(120);
      expect(tight).toEqual([]);
      expect(onRoad).toEqual([]);
      expect(low.map((z) => z.id)).toEqual([]);
      expect(shrines.map((c) => c.name)).toEqual([]);
      // the camps: nobody within 16 m of a shrine, on open level ground, off the slow growth, and no camp in another's sight
      const foes = l.spawns.enemies.filter((e) => e.id >= 2040 && e.id <= 2049);
      const bad: string[] = [];
      for (const e of foes) {
        const p = e.pos;
        for (const c of l.checkpoints) if (c.shrine && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 16) bad.push(`${e.id} is ${Math.hypot(c.pos.x - p.x, c.pos.z - p.z).toFixed(1)} m from the shrine ${c.name}`);
        if (Math.abs(sim.physics.groundHeight(p.x, p.z, p.y + 0.3).y - p.y) > 0.05) bad.push(`${e.id} does not stand on the ground`);
        if (depth(p.x, p.z) > 0) bad.push(`${e.id} stands in the growth`);
        for (const o of foes) if (o.groupId !== e.groupId && sim.physics.lineOfSight({ ...p, y: p.y + 1.6 }, { ...o.pos, y: o.pos.y + 1.1 }) && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 26) bad.push(`${e.id} sees ${o.id} of another camp`);
      }
      console.log(`SUMMER WOOD camps, seed ${seed}: ${foes.map((e) => `${e.id} g${e.groupId}`).join(', ')}`);
      expect(foes.length).toBe(9);
      expect(foes.map((e) => e.groupId)).toEqual([210, 210, 210, 211, 211, 211, 212, 212, 212]);
      expect(bad).toEqual([]);
      expect(run.trail.failed, 'the trail').toBeNull();
      for (const k of ['wood', 'river']) if (!run[k].failed) expect(run[k].t, `${k} against the trail's ${run.trail.t.toFixed(1)} s`).toBeGreaterThan(run.trail.t);
      expect(road, 'the road itself is open').not.toBeNull();
      expect(any!.secs, `a way quicker than the road (${road!.secs.toFixed(1)} s): ${wayText(any)}`).toBeGreaterThan(road!.secs - 0.5); // (the search sprints through water: he wades at 7.5 m/s; the real player's lines above decide)
    }, 600_000);
  });
