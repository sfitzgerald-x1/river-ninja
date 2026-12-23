// POST G (snowPost.ts): the first 60 m archer post on the snowy valley floor, seeds 1–3.
// Verifies group identity, clear bodies on standable ground, 40–55 m outpost distance with clear LOS
// and 60 m ballistic arc, ≥ 60 m of open road beyond 40 m on seed 1, shrine clearance, and clean off-switch.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { ARROW, flightClear, solveShot } from '../../mechanics/archer/ballistics';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { chainOfLevel } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { SNOW_POST, SNOW_POST_ON } from './snowPost';

const LONG = { ...ARROW, life: 2.2 };
const build = (seed: number, on: boolean): Level => {
  const was = SNOW_POST_ON.on;
  SNOW_POST_ON.on = on;
  try { return buildJourney(seed); } finally { SNOW_POST_ON.on = was; }
};

describe('post G: 60 m snowy-valley archer post and outpost', () => {
  it('is on by default and adds nothing when switched off', { timeout: 300_000 }, () => {
    expect(SNOW_POST_ON.on).toBe(true);
    const off = build(1, false);
    expect(off.spawns.enemies.filter((e) => e.groupId === SNOW_POST.group)).toEqual([]);
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: free bodies, 40–55 m outpost with clear 60 m arc, shrine clearance, and long road view`, { timeout: 300_000 }, () => {
      const L = build(seed, true);
      const ph = new PhysicsWorld(L);
      const squad = L.spawns.enemies.filter((e) => e.groupId === SNOW_POST.group);
      expect(squad.map((e) => [e.id, e.class])).toEqual([
        [SNOW_POST.archer.id, 'archer'],
        ...SNOW_POST.outpost.map((o) => [o.id, 'blade']),
      ]);
      const archer = squad[0];
      expect(archer.watch?.length).toBeGreaterThanOrEqual(1);
      for (const e of squad) {
        const p = e.pos;
        expect(ph.querySolids({ min: { x: p.x - 0.33, y: p.y + 0.02, z: p.z - 0.33 }, max: { x: p.x + 0.33, y: p.y + 1.68, z: p.z + 0.33 } }), `enemy ${e.id} body free`).toEqual([]);
        const g = ph.groundHeight(p.x, p.z, p.y + 0.15);
        expect(p.y - g.y, `enemy ${e.id} grounded`).toBeLessThanOrEqual(0.2);
        expect(isUnstandableTop(g.solid), `enemy ${e.id} standable`).toBe(false);
      }
      const eye = { x: archer.pos.x, y: archer.pos.y + 1.35, z: archer.pos.z };
      for (const b of squad.slice(1)) {
        const target = { x: b.pos.x, y: b.pos.y + 1.02, z: b.pos.z };
        const d = Math.hypot(target.x - eye.x, target.y - eye.y, target.z - eye.z);
        expect(d, `outpost ${b.id} distance`).toBeGreaterThanOrEqual(40);
        expect(d, `outpost ${b.id} distance`).toBeLessThanOrEqual(55);
        expect(ph.lineOfSight(eye, target), `LOS to outpost ${b.id}`).toBe(true);
        const shot = solveShot(eye, target, LONG);
        expect(shot.reachable && flightClear(ph, eye, shot.vel, shot.flight, 0.6, LONG), `60 m arc to outpost ${b.id}`).toBe(true);
      }
      // No shrine within 70 m
      for (const c of L.checkpoints) if (c.shrine) {
        const d = Math.hypot(c.pos.x - archer.pos.x, c.pos.z - archer.pos.z);
        expect(d, `shrine ${c.name} clearance`).toBeGreaterThan(70);
      }
      if (seed === 1) {
        const chain = chainOfLevel(L);
        const cps = L.checkpoints.map((c) => c.pos);
        let far = 0, open = 0;
        for (let i = 1; i < chain.length; i++) {
          const a = chain[i - 1], b = chain[i];
          const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 2));
          for (let k = 0; k < n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
            const y = ph.groundHeight(x, z, a.y + ((b.y - a.y) * k) / n + 2.5).y;
            const c = { x, y: y + 1.02, z };
            const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
            if (d <= 40 || d > 60 || !ph.lineOfSight(eye, c)) continue;
            const shot = solveShot(eye, c, LONG);
            if (!shot.reachable || !flightClear(ph, eye, shot.vel, shot.flight, 0.6, LONG)) continue;
            far += 2;
            if (cps.every((q) => Math.hypot(x - q.x, z - q.z) > 25)) open += 2;
          }
        }
        expect(far, '40–60 m road in arc').toBeGreaterThanOrEqual(80);
        expect(open, '40–60 m road open outside checkpoint rings').toBeGreaterThanOrEqual(60);
      }
    });
});
