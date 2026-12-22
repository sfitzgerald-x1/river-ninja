// The sakura maze BUILT: its code on its own ground (sakuraGround.ts), both switched on. What must hold on every seed before the two
// land together: the way is walkable and clear, the fights have their floor, the shrines are quiet, the gates meet the rock.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { afterLate } from '../ascent/afterLate';
import { shrineResumeProblems } from '../ascent/validate';
import { buildJourney } from '../ascent/journey';
import { growthReport } from '../growthRules';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { enemyReachProblem } from '../shrines';
import { longForm } from './mode';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from './sakuraMaze';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 5];
const T = 300_000;

for (const seed of SEEDS)
  describe(`the sakura maze on its own ground, seed ${seed}`, () => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    let level: Level, physics: PhysicsWorld;
    const h = (x: number, z: number) => physics.terrainHeight(x, z);
    const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
    beforeAll(() => {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      level = buildJourney(seed);
      physics = new PhysicsWorld(level);
    }, T);
    afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; });

    it('the trail is walkable end to end, and nothing stands in it', () => {
      const trail = sakuraTrail();
      for (const [x, z] of trail) expect(slope(x, z), `slope at (${x}, ${z})`).toBeLessThan(35);
      const inWay = level.solids.filter((s) => {
        if (s.shape !== 'cylinder') return false;
        const [x, z, r] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, (s.box.max.x - s.box.min.x) / 2];
        return trail.some((p) => Math.hypot(p[0] - x, p[1] - z) < r + 1.3 && s.box.max.y > h(p[0], p[1]) + 0.4);
      });
      expect(inWay.map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    });

    it('no trunk of its own stands between the chase camera and a player who looks where the path goes next', () => {
      const trail = sakuraTrail(), baits = S.bait.map(([x, z]) => `${x},${z}`);
      const hides = level.decor.filter((d) => d.tag === 'sakura-maze' && !baits.includes(`${d.pos.x},${d.pos.z}`)).filter((d) =>
        trail.some(([x, z], i) => {
          const q = trail[i + 12];
          if (!q) return false;
          const l = Math.hypot(q[0] - x, q[1] - z), [u, v] = [(q[0] - x) / l, (q[1] - z) / l], [a, b] = [d.pos.x - x, d.pos.z - z];
          const behind = -(a * u + b * v);
          return behind > 0.5 && behind < 5.6 && Math.abs(a * v - b * u) < 1.4;
        }));
      expect(hides.map((d) => `(${d.pos.x}, ${d.pos.z})`)).toEqual([]);
    }, T);

    it('the keeper’s court is level: his rush ends at a drop of 0.8 m', () => {
      let [lo, hi] = [Infinity, -Infinity];
      for (let x: number = S.court.x0 + 2; x < S.court.x1; x++) for (let z: number = S.court.z0 + 0.5; z <= S.court.z1 - 0.5; z++) (lo = Math.min(lo, h(x, z))), (hi = Math.max(hi, h(x, z)));
      expect(hi - lo).toBeLessThanOrEqual(1.1);
      for (const camp of Object.values(S.camps)) for (const m of camp.men) expect(slope(m.at[0], m.at[1]), `post (${m.at})`).toBeLessThan(18);
    });

    it('both shrines are on open ground and seen by nobody', () => {
      for (const name of ['Half-way shrine', 'Fort shrine']) {
        const c = level.checkpoints.find((q) => q.name === name)!;
        expect(enemyReachProblem(level, physics, c.pos.x, c.pos.y, c.pos.z, true, undefined, 1), name).toBeFalsy();
      }
      expect(shrineResumeProblems(level).filter((p) => /Half-way|Fort shrine/.test(p))).toEqual([]);
    });

    it('no gap is left where a gate meets the rock: nowhere wider than 0.3 m (his body is 0.5)', () => {
      const walls = [...level.solids.filter((s) => s.tag?.startsWith('sakura-')).map((s) => s.box), ...level.barredGates!.flatMap((g) => g.bar)];
      // (shut: whatever stands at this spot closes it at every height a body can pass, up to 4 m over the ground — the grate and the lintel over it, say)
      const shut = (x: number, z: number) => { const g = h(x, z), here = walls.filter((b) => x >= b.min.x - 0.01 && x <= b.max.x + 0.01 && z >= b.min.z - 0.01 && z <= b.max.z + 0.01); return g >= 14.5 || [0.6, 1.2, 1.8, 2.4, 3, 3.6, 4].every((u) => here.some((b) => b.min.y <= g + u && b.max.y >= g + u)); };
      const widest = (n: number, open: (i: number) => boolean) => { let [run, best, at] = [0, 0, 0]; for (let i = 0; i < n; i++) { run = open(i) ? run + 1 : 0; if (run > best) (best = run), (at = i); } return { m: best / 20, at: at / 20 }; };
      const w = S.water, t = S.toll;
      const water = widest(20 * (w.into[1] - w.into[0] + 3), (i) => ![0.4, 1.5, 2.6].some((d) => shut(w.into[0] - 1.5 + i / 20, w.z0 + d)));
      const toll = widest(20 * (t.into[1] - t.into[0] + 3), (i) => ![0.4, 1.5, 2.6].some((d) => shut(t.x0 + d, t.into[0] - 1.5 + i / 20)));
      expect(water.m, `the water gate, ${water.at} m along`).toBeLessThanOrEqual(0.3);
      expect(toll.m, `the toll gate, ${toll.at} m along`).toBeLessThanOrEqual(0.3);
    });

    it('on foot there is one way to the bridge: through the toll gate; and off the path no way to him is quicker than the trail', () => {
      const map = quickMap(new Sim(level), { x0: 8, z0: -262, x1: 122, z1: -62 }), [bar] = level.barredGates![0].bar;
      const shut = (x: number, z: number) => x > bar.min.x - 0.3 && x < bar.max.x + 0.3 && z > bar.min.z - 0.3 && z < bar.max.z + 0.3;
      const trail = sakuraTrail(), start = trail[2], yard = [48, -178] as const, court = [42, -145] as const, bridge = [28, -145] as const;
      for (const [name, from] of [['the glade', start], ['the heavy’s yard', yard], ['the court', court], ['camp 1', [91, -146]]] as const) {
        const w = quickWay(map, from, bridge, { blocked: shut });
        expect(w, `from ${name} with the gate shut: ${wayText(w, 4)}`).toBeNull();
      }
      expect(quickWay(map, court, bridge), 'the gate open').not.toBeNull();
      // (the same ruler for both: along the trail, and anywhere but on it)
      const near = (x: number, z: number, m: number) => trail.some((p) => Math.hypot(p[0] - x, p[1] - z) < m), ends = (x: number, z: number) => Math.min(Math.hypot(x - start[0], z - start[1]), Math.hypot(x - court[0], z - court[1])) < 9;
      const by = quickWay(map, start, court, { blocked: (x, z) => !near(x, z, 2.2) && !ends(x, z) }), off = quickWay(map, start, court, { blocked: (x, z) => near(x, z, 2.2) && !ends(x, z) }), any = quickWay(map, start, court);
      console.log(`SAKURA MAZE built, seed ${seed}, on foot to the court: the trail ${wayText(by, 40)}; never on it ${wayText(off, 20)}; anyhow ${wayText(any, 20)}`);
      expect(by).not.toBeNull();
      expect(off === null || off.secs > by!.secs, wayText(off)).toBe(true);
    }, T);

    it('the rock over the gates is no way on to the ridges: 8.2 m over every place in the fort within 40 m, and no place to stand', () => {
      for (const [rock, name] of [[S.water, 'water'], [S.toll, 'toll']] as const) {
        const m = name === 'toll' ? (rock as typeof S.toll) : undefined, w = rock as typeof S.water;
        const R = m ? { x0: m.x0, x1: m.x1, z0: m.into[0], z1: m.into[1] } : { x0: w.into[0], x1: w.into[1], z0: w.z0, z1: w.z1 };
        const caps = level.solids.filter((s) => s.tag === 'ledge-cap' && s.group === S.group && s.box.min.x >= R.x0 - 0.01 && s.box.max.x <= R.x1 + 0.01 && s.box.min.z >= R.z0 - 0.01 && s.box.max.z <= R.z1 + 0.01);
        expect(caps.length).toBeGreaterThan(8);
        for (const c of caps) {
          expect(c.slideTop && c.climbable === false).toBe(true);
          expect(Math.min(c.box.max.x - c.box.min.x, c.box.max.z - c.box.min.z)).toBeLessThanOrEqual(1.5 + 1e-6);
          for (const d of caps) if (d !== c && Math.max(c.box.min.x, d.box.min.x) <= Math.min(c.box.max.x, d.box.max.x) + 1e-6 && Math.max(c.box.min.z, d.box.min.z) <= Math.min(c.box.max.z, d.box.max.z) + 1e-6) expect(Math.abs(c.box.max.y - d.box.max.y)).toBeGreaterThan(0.2);
        }
        // (every spot of the rock is under a cap)
        for (let x = R.x0 + 0.05; x < R.x1; x += 0.1) for (let z = R.z0 + 0.05; z < R.z1; z += 0.1) expect(caps.some((c) => x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z), `(${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(true);
        const near = level.solids.filter((s) => !s.slideTop && s.tag !== 'trunk' && !s.tag?.startsWith('sakura-') && Math.hypot(Math.max(s.box.min.x - R.x1, 0, R.x0 - s.box.max.x), Math.max(s.box.min.z - R.z1, 0, R.z0 - s.box.max.z)) <= 40);
        expect(Math.min(...caps.map((c) => c.box.max.y)) - Math.max(...near.map((s) => s.box.max.y)), name).toBeGreaterThanOrEqual(8.2);
      }
    }, T);

    it('the crests carry their stones: slide-off, at most 1.5 m thick, and none level with the gates’ crag beside it', () => {
      const own = afterLate(level), stones = level.solids.filter((s) => own.get(s.id) === 'the sakura maze'), crag = level.solids.filter((s) => s.tag === 'ledge-cap' && s.group === S.group && !own.has(s.id));
      expect(stones.length).toBeGreaterThan(200);
      expect(crag.length).toBe(24);
      for (const s of stones) {
        expect(s.slideTop && s.climbable === false && s.tag === 'ledge-cap').toBe(true);
        expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThanOrEqual(1.5);
        for (const c of crag) if (s.box.min.x <= c.box.max.x && s.box.max.x >= c.box.min.x && s.box.min.z <= c.box.max.z && s.box.max.z >= c.box.min.z) expect(Math.abs(s.box.max.y - c.box.max.y), `stone ${s.id}, crag ${c.id}`).toBeGreaterThan(0.3);
      }
    });

    it('no trunk of the maze stands within 3 m plus its radius of a ridge’s crest', () => {
      const own = afterLate(level), stones = level.solids.filter((s) => own.get(s.id) === 'the sakura maze');
      const kin = new Set(level.decor.filter((d) => d.tag === 'sakura-maze').map((d) => `${d.pos.x},${d.pos.z}`));
      for (const t of level.solids) if (t.tag === 'trunk') {
        const [x, z, r] = [(t.box.min.x + t.box.max.x) / 2, (t.box.min.z + t.box.max.z) / 2, (t.box.max.x - t.box.min.x) / 2];
        if (!kin.has(`${Math.round(x * 1000) / 1000},${Math.round(z * 1000) / 1000}`)) continue;
        for (const s of stones) expect(Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)), `trunk ${t.id} at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThan(3 + r);
      }
    });

    it('its growth keeps the rules for ground that slows', () => {
      const r = growthReport(level);
      console.log(`SAKURA MAZE built, seed ${seed}: ${r.shares.map((s) => `${s.what}: ${Math.round(s.area)} m², ${Math.round(s.full * 100)} % at full effect, ${Math.round(s.mean * 100)} % of the slow-down`).join('; ')}`);
      expect(r.problems.filter((p) => p.startsWith('growth'))).toEqual([]);
    });

    it('every tree it plants stands on its ground, none on the rock', () => {
      for (const d of level.decor) if (d.tag === 'sakura-maze') {
        expect(Math.abs(d.pos.y - h(d.pos.x, d.pos.z)), `(${d.pos.x}, ${d.pos.z})`).toBeLessThan(0.05);
        expect(d.pos.y).toBeLessThan(d.pos.z > -200 ? 7.7 : 12);
      }
    });
  });
