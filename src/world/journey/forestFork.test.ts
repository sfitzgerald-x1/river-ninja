// TWO WAYS FROM THE START of the bamboo maze (the user: "offer two paths at the start of the bamboo maze"). On the built level,
// seeds 1–3:
//  - both are lit and leave the start's own clearing, each with a lantern within 12 m of the start's shrine;
//  - they part at once (10 m apart 15 m along), never touch, and meet again before the glade; neither has a dead end on it;
//  - the second is one flowing curve on dry, gentle, open ground, and longer than the first: a choice, not a short cut;
//  - THE REAL PLAYER walks the second there and back (the first is `forestWay.test.ts`'s).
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
import { evenly, turnRadius } from './smoothWay';

const len = (p: readonly (readonly [number, number])[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);

describe('two ways from the start of the bamboo maze', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: both lit, both through, and the real player walks the second`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const phys = new PhysicsWorld(L);
      const problems: string[] = [];
      const wayOf = (W: readonly string[]) => {
        const out: [number, number][] = [];
        for (let i = 0; i + 1 < W.length; i++) {
          const t = FOREST_DESIGN.trails.find((q) => (q.a === W[i] && q.b === W[i + 1]) || (q.b === W[i] && q.a === W[i + 1]))!;
          expect(t?.lit, `${W[i]} → ${W[i + 1]}`).toBe(true);
          const p = L.paths!.find((q) => q.id === `forest-trail-${t.a}-${t.b}`)!;
          expect(p.main, p.id).toBe(true);
          const pts = (t.a === W[i] ? p.points : [...p.points].reverse()).map((q): [number, number] => [q.x, q.z]);
          if (i) expect(pts[0]).toEqual(out[out.length - 1]);
          out.push(...pts.slice(i ? 1 : 0));
        }
        return out;
      };
      const W2 = FOREST_DESIGN.secondWay as readonly string[];
      const W1 = FOREST_DESIGN.litWay as readonly string[];
      const end = W1.indexOf(W2[W2.length - 1]);
      expect(end).toBeGreaterThan(0);
      expect(end).toBeLessThan(W1.indexOf('G'));
      const one = evenly(wayOf(W1.slice(0, end + 1)), 0.5);
      const two = evenly(wayOf(W2), 0.5);
      expect(two[0]).toEqual(one[0]);
      expect(two[two.length - 1]).toEqual(one[one.length - 1]);
      const apart = (i: number) => Math.min(...one.map((q) => Math.hypot(q[0] - two[i][0], q[1] - two[i][1])));
      expect(apart(30)).toBeGreaterThan(10);
      for (let i = 30; i < two.length - 40; i++) if (apart(i) < 9) problems.push(`the ways touch at (${two[i][0].toFixed(1)}, ${two[i][1].toFixed(1)})`);
      expect(len(two)).toBeGreaterThan(len(one) + 20);
      const lamps = L.decor.filter((d) => d.tag === 'forest-lantern-lit');
      for (const [k, w] of [one, two].entries()) {
        const near = lamps.filter((d) => Math.hypot(d.pos.x - one[0][0], d.pos.z - one[0][1]) < 12 && Math.min(...w.slice(0, 40).map((q) => Math.hypot(q[0] - d.pos.x, q[1] - d.pos.z))) < 4);
        if (!near.length) problems.push(`way ${k + 1} has no lantern in sight of the start`);
      }
      // (nothing tall by the start hides one way more than the other: no stem of the old road's within 11 m; the hunt's canes
      // keep off both ways: forestTrails.test.ts)
      expect(L.decor.filter((d) => d.kind === 'bamboo' && Math.hypot(d.pos.x - one[0][0], d.pos.z - one[0][1]) <= 11).map((d) => d.id)).toEqual([]);
      const line = evenly(two, 1);
      for (let i = 2; i < line.length - 2; i++) {
        const r = turnRadius(line[i - 2], line[i], line[i + 2]);
        if (r < 5) problems.push(`a ${r.toFixed(1)} m turn at (${line[i][0].toFixed(1)}, ${line[i][1].toFixed(1)})`);
      }
      let prev: number | null = null;
      for (const [x, z] of two) {
        const top = phys.groundHeight(x, z);
        const at = `(${x.toFixed(1)}, ${z.toFixed(1)})`;
        if (prev !== null && Math.abs(top.y - prev) > 0.5) problems.push(`a ${(top.y - prev).toFixed(2)} m step at ${at}`);
        if (hf.slopeDeg(x, z) > 30) problems.push(`${hf.slopeDeg(x, z).toFixed(0)}° at ${at}`);
        if (phys.waterAt(x, z)) problems.push(`water at ${at}`);
        const s = L.solids.find((q) => x > q.box.min.x - 0.6 && x < q.box.max.x + 0.6 && z > q.box.min.z - 0.6 && z < q.box.max.z + 0.6 && q.box.min.y < top.y + 1.8 && q.box.max.y > top.y + 0.3);
        if (s) problems.push(`#${s.id} ${s.tag ?? s.material} across it at ${at}`);
        prev = top.y;
      }
      const bare = structuredClone(L);
      bare.spawns.enemies = [];
      for (const route of [line, [...line].reverse()]) {
        const sim = new Sim(structuredClone(bare));
        const [x, z] = route[0];
        const player = createPlayer({ spawn: { x, y: phys.groundHeight(x, z).y, z }, yaw: 0 });
        sim.add(player);
        for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
        const r = driveRoute(sim, player, route.map(([a, b]) => ({ x: a, z: b })), { legTimeout: 20 });
        if (r.failure) problems.push(`the player: ${JSON.stringify(r.failure).slice(0, 120)}`);
      }
      console.log(`FORK seed ${seed}: the first way ${len(one).toFixed(0)} m, the second ${len(two).toFixed(0)} m; problems ${problems.length}`);
      expect([...new Set(problems)].slice(0, 30)).toEqual([]);
    });
});
