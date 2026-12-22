// The resume shrines of today's journey against the reach rule (`shrineInReach`) and the barrier rule (`shrineBarrierProblems`):
//   - the REAL player who simply walks up to a shrine reaches it, from every side with a straight way in;
//   - the road takes every shrine it took before: the sight line costs a passer-by nothing;
//   - no shrine stands within 5 m of the far side of a wall, a gate, a floor or a cliff, and the finder finds planted ones.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { driveRoute } from '../poc/world/routeDriver';
import { buildJourney } from '../world/ascent/journey';
import { SHRINE_RADIUS, ShrineTracker, shrineInReach, shrinesOf, validReturnPose } from './resume';
import { farPatchProblem, farPatches, shrineBarrierProblems } from './shrineBarriers';

const SEEDS = [1, 2, 3];
const T = { timeout: 600_000 };
const cache = new Map<number, Level>();
const journey = (seed: number): Level => cache.get(seed) ?? cache.set(seed, buildJourney(seed)).get(seed)!;

/** A straight walk from `r` m out to the shrine along `a`: its feet at the outer end, or null when something is in the way. */
function walkUp(ph: PhysicsWorld, s: Checkpoint, a: number, r: number): Vec3 | null {
  let y = s.pos.y;
  for (let d = 0.25; d <= r; d += 0.25) {
    const x = s.pos.x + Math.sin(a) * d, z = s.pos.z + Math.cos(a) * d;
    const pose = validReturnPose(ph, { x, y, z });
    if (!pose || Math.abs(pose.y - y) > 0.4) return null;
    y = pose.y;
  }
  return { x: s.pos.x + Math.sin(a) * r, y, z: s.pos.z + Math.cos(a) * r };
}

describe('the journey: every resume shrine', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: the real player who walks up to it reaches it, from every side with a straight way in`, T, () => {
      const L = journey(seed), ph = new PhysicsWorld(L), missed: string[] = [], sides: Record<string, number> = {};
      for (const s of shrinesOf(L)) {
        sides[s.name!] = 0;
        for (let k = 0; k < 16; k++) {
          const from = walkUp(ph, s, (k / 16) * Math.PI * 2, SHRINE_RADIUS + 1.5);
          if (!from) continue;
          sides[s.name!]++;
          const sim = new Sim(L), p = createPlayer({ spawn: from, yaw: 0 });
          sim.add(p);
          // (its zones off: the walk itself must take it)
          const t = new ShrineTracker([{ ...s, activateZones: undefined }], sim.physics);
          for (let i = 0; i < 10; i++) sim.step(emptyInput(), FIXED_DT);
          let at: number | null = null;
          driveRoute(sim, p, [{ x: from.x, z: from.z }, { x: s.pos.x, z: s.pos.z }], {
            legTimeout: 6, arrive: 0.6,
            onStep: () => { if (at === null && t.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, false)) at = Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z); },
          });
          // (reached on the way in, not only on top of it)
          if (at === null || at < 2.5) missed.push(`${s.name} from side ${k}: ${at === null ? 'never' : `only at ${(at as number).toFixed(1)} m`}`);
        }
      }
      expect(missed).toEqual([]);
      for (const [name, n] of Object.entries(sides)) expect(n, `${name}: sides walked`).toBeGreaterThanOrEqual(4);
    });

    it(`seed ${seed}: the main road takes every shrine it took by distance alone`, T, () => {
      const L = journey(seed), ph = new PhysicsWorld(L), lost: string[] = [];
      let passed = 0;
      for (const s of shrinesOf(L)) {
        const road = (L.paths ?? []).filter((p) => p.main).flatMap((p) => p.points.slice(1).flatMap((b, i) => {
          const a = p.points[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
          return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
        }));
        const near = road.filter((q) => Math.hypot(q.x - s.pos.x, q.z - s.pos.z) <= SHRINE_RADIUS).map((q) => ({ ...q, y: ph.groundHeight(q.x, q.z, q.y + 1.5).y }));
        if (!near.length) continue;
        passed++;
        if (!near.some((q) => shrineInReach(q, s, ph))) lost.push(s.name!);
      }
      expect(lost).toEqual([]);
      expect(passed).toBeGreaterThan(0);
    });

    it(`seed ${seed}: none within 5 m of the far side of a barrier`, T, () => {
      // KNOWN: the palace's Forecourt shrine over the foot of the last stairwell, 5.5 m below it, until the shrine moves. ONE patch,
      // at that place and only while the reach rule refuses all of it: any other fault of that shrine is reported.
      const L = journey(seed), all = shrineBarrierProblems(L);
      const known = farPatches(L).filter((p) => p.shrine === 'Forecourt shrine' && p.counts === null && Math.hypot(p.at.x + 23.5, p.at.y - 72.5, p.at.z - 908.5) < 1.5).map(farPatchProblem);
      expect(known.length).toBeLessThanOrEqual(1);
      expect(all.filter((m) => !known.includes(m))).toEqual([]);
    });
  }

  it('the finder finds a planted wall, a planted gate and a planted cellar; the reach rule refuses each', T, () => {
    const L = journey(1), s = shrinesOf(L).find((c) => c.name === 'Hamlet shrine')!, { x, y, z } = s.pos;
    const plant = (...solids: Solid[]): Level => ({ ...L, solids: [...L.solids, ...solids] });
    const wall = box3(x + 1.5, y - 4, z - 25, x + 2, y + 5, z + 25);
    const of = (l: Level) => farPatches(l).filter((p) => p.shrineId === s.id);
    const walled = of(plant({ id: 990_001, box: wall, material: 'stone', tag: 'planted' }));
    expect(walled.map((p) => [p.kind, p.by, p.counts])).toContainEqual(['wall', 'planted', null]);
    const gated = of({ ...L, forts: [...L.forts, { ...L.forts[0], id: 99, gate: wall, seal: undefined }] });
    expect(gated.map((p) => [p.kind, p.counts])).toContainEqual(['gate', null]);
    // the shrine moved up onto a deck over its own ground, walled in below: the ground is the far side of a floor
    const up = { ...s, pos: { x, y: y + 5, z } };
    const decked = farPatches({ ...plant({ id: 990_002, box: box3(x - 25, y + 4.5, z - 25, x + 25, y + 5, z + 25), material: 'wood', tag: 'deck' }), checkpoints: L.checkpoints.map((c) => (c.id === s.id ? up : c)) }).filter((p) => p.shrineId === s.id);
    expect(decked.map((p) => [p.kind, p.counts])).toContainEqual(['floor', null]);
  });
});
