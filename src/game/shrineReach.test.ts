// The resume shrines of today's journey against the reach rule (`shrineInReach`) and the barrier rule (`shrineBarrierProblems`):
//   - the REAL player who simply walks up to a shrine reaches it, from every side with a straight way in;
//   - so does the real player who only sprints past on the road, at full sprint, for every shrine, by its reach or by a zone across the road;
//   - no shrine stands within 5 m of the far side of a wall, a gate, a floor or a cliff, and the finder finds planted ones.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { MOVE } from '../mechanics/shared/tuning';
import { driveRoute } from '../poc/world/routeDriver';
import { buildJourney } from '../world/ascent/journey';
import { SHRINE_DY, SHRINE_RADIUS, ShrineTracker, shrinesOf, validReturnPose } from './resume';
import { farPatches, shrineBarrierProblems } from './shrineBarriers';

const SEEDS = [1, 2, 3];
const T = { timeout: 600_000 };
const cache = new Map<number, Level>();
const journey = (seed: number): Level => cache.get(seed) ?? cache.set(seed, buildJourney(seed)).get(seed)!;

/** He is still sprinting when a shrine takes him: at least this fast (m/s, horizontal). */
const SPRINTING = 0.9 * MOVE.sprintSpeed;
/** The road (m) he needs from a standing start to his full sprint, v² / 2a in each gear: to the run at groundAccel (0.60 m), from
 *  there to the sprint at sprintAccel (2.33 m); and half a metre, for the road is looked at by half metres, so he can come into
 *  the reach that much before the point found. 3.4 m in all. (He has 90 % of it after 2.1 m: the rest is his margin.) */
const RUN_UP = MOVE.runSpeed ** 2 / (2 * MOVE.groundAccel) + (MOVE.sprintSpeed ** 2 - MOVE.runSpeed ** 2) / (2 * MOVE.sprintAccel) + 0.5;

/** A road by half metres (or less), and how far along it (m) each point is. */
function byHalfMetres(pts: readonly Vec3[]): { line: Vec3[]; along: number[] } {
  const line: Vec3[] = [], along = [0];
  pts.slice(1).forEach((b, i) => { const a = pts[i], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)); for (let k = i ? 1 : 0; k <= n; k++) line.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }); });
  for (let k = 1; k < line.length; k++) along.push(along[k - 1] + Math.hypot(line[k].x - line[k - 1].x, line[k].z - line[k - 1].z));
  return { line, along };
}
/** The road goes on where one piece's end lies on another's (within a metre): the piece, not yet in `used`, he comes by to `start`. */
function pieceBefore(L: Level, start: Vec3, used: Set<string>): Vec3[] | null {
  for (const p of (L.paths ?? []).filter((q) => q.main && !used.has(q.id)))
    for (const pts of [p.points, [...p.points].reverse()]) {
      const e = pts[pts.length - 1];
      if (Math.hypot(e.x - start.x, e.z - start.z) <= 1 && Math.abs(e.y - start.y) <= 1) { used.add(p.id); return pts; }
    }
  return null;
}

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

    it(`seed ${seed}: the REAL player who sprints past on the road, either way, gets every shrine he passes, by its reach or by its zones`, T, () => {
      const L = journey(seed), missed: string[] = [];
      const ran: Record<string, { reach: number; zone: number; slowest: number; short: string[]; left: string[] }> = {};
      for (const s of shrinesOf(L)) {
        const R = (ran[s.name!] = { reach: 0, zone: 0, slowest: Infinity, short: [] as string[], left: [] as string[] });
        const inZone = (q: Vec3, up = 0) => (s.activateZones ?? []).some((b) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z && q.y >= b.min.y - up && q.y <= b.max.y + up);
        for (const road of (L.paths ?? []).filter((p) => p.main))
          for (const way of ['as drawn', 'reversed'] as const) {
            const pts = way === 'as drawn' ? road.points : [...road.points].reverse(), run = `${road.id} ${way}`;
            let { line, along } = byHalfMetres(pts);
            const d = (q: Vec3) => Math.hypot(q.x - s.pos.x, q.z - s.pos.z);
            let nearest = line.reduce((b, q, i) => (d(q) < d(line[b]) ? i : b), 0);
            const reach = d(line[nearest]) <= SHRINE_RADIUS - 0.25 && Math.abs(line[nearest].y - s.pos.y) <= 1.5;
            const inReach = (q: Vec3) => d(q) <= SHRINE_RADIUS && Math.abs(q.y - s.pos.y) < SHRINE_DY;
            // (a road that passes farther off takes it by a zone laid across it)
            let at = reach ? nearest : line.findIndex((q) => inZone(q, 0.5));
            if (at < 0) continue;
            // the first point of the road where it can take him: he is at full sprint by then, or the road is too short for it
            let enter = line.findIndex((q) => inReach(q) || (!reach && inZone(q, 0.5)));
            // (a short piece: he comes by the ones before it, as far as the road goes on without a gap he has to jump or kick across)
            for (let used = new Set([road.id]), more = pts as readonly Vec3[]; along[enter] < RUN_UP; ) {
              const piece = pieceBefore(L, more[0], used);
              if (!piece) break;
              const was = line.length;
              more = [...piece, ...more];
              ({ line, along } = byHalfMetres(more));
              const by = line.length - was;
              nearest += by; at += by; enter += by;
              while (enter > 0 && inReach(line[enter - 1])) enter--; // (the piece before may come within the reach already)
            }
            if (along[enter] < RUN_UP) { R.left.push(`${run}: ${along[enter].toFixed(1)} m of road before it`); continue; }
            // from 30 points before (15 m where they are half a metre apart), or farther back if that leaves less than the run-up, to 10 m past
            let from = Math.max(0, at - 30);
            while (from > 0 && along[enter] - along[from] < RUN_UP) from--;
            const to = Math.min(line.length - 1, at + 20), end = line[to], before = line[to - 1], sim = new Sim(L);
            const p = createPlayer({ spawn: { ...line[from], y: sim.physics.groundHeight(line[from].x, line[from].z, line[from].y + 1.5).y }, yaw: 0 });
            sim.add(p);
            const t = new ShrineTracker([reach ? { ...s, activateZones: undefined } : s], sim.physics); // (its zones off: the reach itself)
            // (7 s, or as long as a mere run takes where the stretch is longer; until he has passed its last point, so a road that ends at the shrine is run to its end)
            const steps = Math.max(420, Math.ceil((along[to] - along[from]) / MOVE.runSpeed / FIXED_DT));
            const past = () => (p.pos.x - end.x) * (end.x - before.x) + (p.pos.z - end.z) * (end.z - before.z) >= 0;
            let i = from, near = 0, speed: number | null = null;
            for (let step = 0; step < steps && !(i === to && past()); step++) {
              while (i < to && Math.hypot(line[i].x - p.pos.x, line[i].z - p.pos.z) < 2) i++;
              const input = scriptedInput(['forward', 'sprint'], step === 0 ? ['sprint'] : [], [], Math.atan2(line[i].x - p.pos.x, line[i].z - p.pos.z));
              input.held.sprint = 1;
              sim.step(input, FIXED_DT);
              const on = p.view().grounded;
              if (on && (reach ? inReach(p.pos) : inZone(p.pos))) near++;
              if (t.step({ pos: p.pos, alive: p.alive(), grounded: on }, false)) speed = Math.hypot(p.vel.x, p.vel.z);
            }
            const stopped = `stopped at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${d(p.pos).toFixed(1)} m off`;
            if (near) R[reach ? 'reach' : 'zone']++;
            else { R.short.push(`${run}: ${stopped}`); missed.push(`${s.name} on ${run}: never came near it, ${stopped}`); }
            if (near && speed === null) missed.push(`${s.name} on ${run}: ${near} steps in its ${reach ? 'reach' : 'zone'}, never taken`);
            if (speed !== null) {
              R.slowest = Math.min(R.slowest, speed);
              if (speed < SPRINTING) missed.push(`${s.name} on ${run}: taken at ${speed.toFixed(1)} m/s, not sprinting (≥ ${SPRINTING.toFixed(2)})`);
            }
          }
      }
      console.log(`SHRINE ROADS seed ${seed}: ${Object.entries(ran).map(([n, k]) => `${n}: ${k.reach} by reach, ${k.zone} by zone${k.reach + k.zone ? `, slowest ${k.slowest.toFixed(1)} m/s` : ''}${k.short.length ? `, NOT RUN ${k.short.join('; ')}` : ''}${k.left.length ? `, LEFT OUT (under ${RUN_UP.toFixed(1)} m of run-up) ${k.left.join('; ')}` : ''}`).join(' | ')}`);
      expect(missed).toEqual([]);
      for (const [name, r] of Object.entries(ran)) expect(r.reach + r.zone, `${name}: runs past it`).toBeGreaterThan(0);
    });

    it(`seed ${seed}: none within 5 m of the far side of a barrier`, T, () => {
      expect(shrineBarrierProblems(journey(seed))).toEqual([]);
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
