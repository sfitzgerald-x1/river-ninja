// THE LIT WAY through the bigger bamboo valley (the user's map): from the stair's top, past the lantern glade, over the river,
// up the slope on the east bank, back over the second bridge to the village. On the built level, seeds 1–3:
//  - the way is one chain of lit trails, start to village, and it goes where the map says: both bridges, the climb between them;
//  - it is one flowing curve, no turn tighter than 5 m, the joins of its pieces included; nothing is laid over the gorge;
//  - it lies on the finished ground: every point's height is the ground's (or the deck's), and nothing stands across it;
//  - the camps' places are open and nearly level; every lantern stands clear of every trail, dry, on the ground;
//  - THE REAL PLAYER walks all of it, both ways (`driveRoute`).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { isLanternBody } from './lanternBodies';
import { evenly, turnRadius } from './smoothWay';

const node = (id: string) => FOREST_DESIGN.nodes.find((n) => n.id === id)!;
const segDist = (x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }) => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
};

describe("the lit way through the bamboo valley", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: laid on the ground, open, lit, and walked both ways by the real player`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const phys = new PhysicsWorld(L);
      const under = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => !isLanternBody(s)) }); // (what a lantern stands on, not its own body)
      const problems: string[] = [];
      const at = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;

      // one chain
      const way: { x: number; y: number; z: number; deck: boolean }[] = [];
      let rim = 0; // (the gorge's near rim: the way's point there; the next one is the far rim's)
      const W = FOREST_DESIGN.litWay;
      for (let i = 0; i + 1 < W.length; i++) {
        const [a, b] = [W[i], W[i + 1]] as [string, string];
        const t = FOREST_DESIGN.trails.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
        expect(t?.lit, `${a} → ${b}`).toBe(true);
        const p = L.paths!.find((q) => q.id === `forest-trail-${t!.a}-${t!.b}`)!;
        const pts = t!.a === a ? p.points : [...p.points].reverse();
        // (each piece begins exactly where the last one ends, by its node)
        expect(Math.hypot(pts[0].x - node(a).x, pts[0].z - node(a).z), `${a} → ${b} starts by ${a}`).toBeLessThan(3.5);
        if (i) expect([pts[0].x, pts[0].z]).toEqual([way[way.length - 1].x, way[way.length - 1].z]);
        if (t!.gap) (rim = way.length - 1), expect(pts.length, 'nothing laid over the gorge').toBe(2);
        way.push(...pts.slice(i ? 1 : 0).map((q) => ({ ...q, deck: !!t!.bridge })));
      }
      expect([way[rim].x, way[rim].z, way[rim + 1].x, way[rim + 1].z], 'the gorge, rim to rim').toEqual([103, 691, 57, 691]);
      const order = (id: string) => W.indexOf(id as never);
      expect(order('G')).toBeLessThan(order('B1W'));
      expect(node('B1W').x < 70 && node('B1E').x > 80 && node('E1').z < 658 && node('E2').z > 658 && node('B2E').x > 80 && node('B2W').x < 70).toBe(true);
      expect(node('E2').z).toBeLessThan(node('B2E').z);

      // ONE FLOWING CURVE (the user: "path could be a bit smoother here"): no turn tighter than 5 m anywhere on it, the places
      // where two pieces meet included — so the inside edge, half a width in, stays round
      const halves = [way.slice(0, rim + 1), way.slice(rim + 1)];
      for (const half of halves) {
        const line = evenly(half.map((q): [number, number] => [q.x, q.z]), 1);
        for (let i = 2; i < line.length - 2; i++) {
          const r = turnRadius(line[i - 2], line[i], line[i + 2]);
          if (r < 5) problems.push(`a ${r.toFixed(1)} m turn at ${at(line[i][0], line[i][1])}`);
        }
      }

      // on the ground, nothing across it
      for (let i = 0; i + 1 < way.length; i++) {
        if (i === rim) continue;
        const [a, b] = [way[i], way[i + 1]];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
        let prev: number | null = null;
        for (let k = 0; k <= n; k++) {
          const x = a.x + ((b.x - a.x) * k) / n;
          const z = a.z + ((b.z - a.z) * k) / n;
          const top = phys.groundHeight(x, z);
          const deck = top.solid?.tag === 'bridge';
          if (prev !== null && Math.abs(top.y - prev) > 0.5) problems.push(`a ${(top.y - prev).toFixed(2)} m step at ${at(x, z)}`);
          if (!deck && hf.slopeDeg(x, z) > 30) problems.push(`${hf.slopeDeg(x, z).toFixed(0)}° at ${at(x, z)}`);
          if (!deck && phys.waterAt(x, z)) problems.push(`water at ${at(x, z)}`);
          const s = L.solids.find((q) => q.tag !== 'bridge' && x > q.box.min.x - 0.6 && x < q.box.max.x + 0.6 && z > q.box.min.z - 0.6 && z < q.box.max.z + 0.6 && q.box.min.y < top.y + 1.8 && q.box.max.y > top.y + 0.3);
          if (s) problems.push(`#${s.id} ${s.tag ?? s.material} across it at ${at(x, z)}`);
          prev = top.y;
        }
        if (Math.abs(a.y - phys.groundHeight(a.x, a.z).y) > 0.05) problems.push(`its height ${a.y} is not the ground's at ${at(a.x, a.z)}`);
      }

      // the camps' places
      for (const id of FOREST_DESIGN.camps) {
        const c = node(id);
        let lo = Infinity;
        let hi = -Infinity;
        for (let r = 0; r <= 5; r += 1)
          for (let k = 0; k < 12; k++) {
            const x = c.x + r * Math.cos((k * Math.PI) / 6);
            const z = c.z + r * Math.sin((k * Math.PI) / 6);
            lo = Math.min(lo, hf.height(x, z));
            hi = Math.max(hi, hf.height(x, z));
            if (phys.waterAt(x, z)) problems.push(`camp ${id}: water at ${at(x, z)}`);
          }
        if (hi - lo > 1.6) problems.push(`camp ${id}: ${(hi - lo).toFixed(1)} m of fall across it`);
        for (const s of L.solids) {
          const d = Math.hypot(Math.max(s.box.min.x - c.x, 0, c.x - s.box.max.x), Math.max(s.box.min.z - c.z, 0, c.z - s.box.max.z));
          if (d < c.r - 1 && s.box.max.y > hf.height(c.x, c.z) + 0.3 && s.box.min.y < hf.height(c.x, c.z) + 3) problems.push(`camp ${id}: #${s.id} ${s.tag ?? s.material} stands in it`);
        }
      }

      // the lanterns
      const lines = L.paths!.filter((p) => p.id.startsWith('forest-trail-') || p.id === 'village-road');
      const lamps = L.decor.filter((d) => d.tag === 'forest-lantern-lit');
      expect(lamps.length).toBe(FOREST_DESIGN.lanterns.filter((l) => l.lit && !l.gone).length);
      // (the glade: one lantern where three stood together, the one beside the lit way on)
      const glade = lamps.filter((d) => Math.hypot(d.pos.x + 48.8, d.pos.z - 618) < 6);
      expect(glade.length, 'one lantern in the glade').toBe(1);
      expect(Math.hypot(glade[0].pos.x + 49.32, glade[0].pos.z - 620.66), 'it is the one by the way on (the build moves it clear of the trail)').toBeLessThan(2.5);
      for (const d of lamps) {
        for (const p of lines) for (let i = 0; i + 1 < p.points.length; i++) if (segDist(d.pos.x, d.pos.z, p.points[i], p.points[i + 1]) < p.width / 2 + 0.3) problems.push(`a lantern on ${p.id} at ${at(d.pos.x, d.pos.z)}`);
        if (Math.abs(d.pos.y - under.groundHeight(d.pos.x, d.pos.z).y) > 0.05 || phys.waterAt(d.pos.x, d.pos.z) || hf.slopeDeg(d.pos.x, d.pos.z) > 30) problems.push(`a lantern off its ground at ${at(d.pos.x, d.pos.z)}`);
      }
      expect([...new Set(problems)].slice(0, 40)).toEqual([]);

      // the real player, there and back on each side of the gorge (alone: the ground is what is tried; the crossing has its own rows)
      const bare = structuredClone(L);
      bare.spawns.enemies = [];
      for (const route of halves.flatMap((h) => [h, [...h].reverse()])) {
        const sim = new Sim(structuredClone(bare));
        const p = createPlayer({ spawn: { x: route[0].x, y: route[0].y, z: route[0].z }, yaw: 0 });
        sim.add(p);
        for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
        const r = driveRoute(sim, p, route.map((q) => ({ x: q.x, z: q.z })), { legTimeout: 30 });
        const len = route.reduce((s, q, i) => (i ? s + Math.hypot(q.x - route[i - 1].x, q.z - route[i - 1].z) : 0), 0);
        console.log(`WAY seed ${seed} ${halves.includes(route) ? 'there' : 'back'}: ${len.toFixed(0)} m, ${r.legs}/${route.length - 1} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, failure ${r.failure}`);
        expect(r.failure).toBeNull();
      }
    });
});
