import { describe, it, expect } from 'vitest';
import { buildJourney } from '../../ascent/journey';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import type { Action } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';

describe('summer tower climb benchmark', () => {
  it('measures 24 reachable approaches x run/sprint x (-30, 0, +30 deg) on every level (before/after)', () => {
    const L = buildJourney(1), ph = new PhysicsWorld(L), up = palaceLift(L);
    const P = GARDEN_PLAN.tower.platforms;
    const floor = GARDEN_PLAN.floor;
    const levels = [
      { k: 0, low: floor, high: P[0].top, cx: P[0].at[0], cz: P[0].at[1], r: P[0].r, prev: null as null | typeof P[0] },
      { k: 1, low: P[0].top, high: P[1].top, cx: P[1].at[0], cz: P[1].at[1], r: P[1].r, prev: P[0] },
      { k: 2, low: P[1].top, high: P[2].top, cx: P[2].at[0], cz: P[2].at[1], r: P[2].r, prev: P[1] },
    ];

    const sim = new Sim(L);
    for (const lv of levels) {
      // Find all reachable angles around this cylinder (where standable floor at lv.low exists outside rim lv.r)
      const angles: number[] = [];
      for (let i = 0; i < 360; i++) {
        const a = (i * Math.PI) / 180;
        const dist = lv.r + 1.3;
        const sx = lv.cx + Math.cos(a) * dist, sz = lv.cz + Math.sin(a) * dist;
        // Must be inside previous platform (if k > 0) and on standable floor at lv.low
        if (lv.prev && Math.hypot(sx - lv.prev.at[0], sz - lv.prev.at[1]) > lv.prev.r - 0.55) continue;
        const gh = ph.groundHeight(sx, sz, lv.low + up + 1.6);
        if (!Number.isFinite(gh.y) || Math.abs(gh.y - (lv.low + up)) > 0.35) continue;
        // Also exclude angles blocked by outer court walls (east x >= 110.5 or south z <= 834)
        if (sx > 110.2 || sz < 834.2) continue;
        // Must have standable landing space 0.6 m inside the rim at lv.high (excludes the sheer back face where the next drum sits flush)
        const lx = lv.cx + Math.cos(a) * (lv.r - 0.65), lz = lv.cz + Math.sin(a) * (lv.r - 0.65);
        const lgh = ph.groundHeight(lx, lz, lv.high + up + 10);
        if (!Number.isFinite(lgh.y) || Math.abs(lgh.y - (lv.high + up)) > 0.25) continue;
        angles.push(a);
      }
      if (angles.length === 0) { console.log(`LEVEL ${lv.k + 1}: NO ANGLES`); continue; }
      // Pick 24 evenly spaced reachable angles
      const picked: number[] = [];
      for (let i = 0; i < 24; i++) picked.push(angles[Math.floor((i * angles.length) / 24)]);

      let total = 0, upOk = 0, fellBack = 0;
      const failAngles: number[] = [];
      for (const a of picked) {
        // Exact distance back along ray a from (cx, cz) that stays >= 0.45 m inside prev rim (if k > 0) and >= 1.3 m outside rim
        let d = lv.r + 1.6;
        if (lv.prev) {
          // Find max d along ray a inside prev.r - 0.5
          for (let t = lv.r + 2.4; t >= lv.r + 0.9; t -= 0.1) {
            const tx = lv.cx + Math.cos(a) * t, tz = lv.cz + Math.sin(a) * t;
            if (Math.hypot(tx - lv.prev.at[0], tz - lv.prev.at[1]) <= lv.prev.r - 0.5) { d = t; break; }
          }
        }
        const sx = lv.cx + Math.cos(a) * d, sz = lv.cz + Math.sin(a) * d;
        const inwardYaw = Math.atan2(-Math.cos(a), -Math.sin(a)); // yaw 0 = +Z, yaw = atan2(dx, dz)
        for (const sprint of [false, true]) {
          for (const deg of [-30, 0, 30]) {
            total++;
            const yaw = inwardYaw + (deg * Math.PI) / 180;
            const pl = createPlayer({ spawn: { x: sx, y: lv.low + up + 0.05, z: sz }, yaw });
            sim.actors.length = 0;
            sim.add(pl);
            let reachedAt = -1, fell = false, maxY = pl.pos.y, minDist = 99, modes = new Set<string>();
            // Jump once when close to the rim (when horizontal distance to rim <= 1.2 m or after 0.25 s)
            let jumped = false;
            for (let step = 0; step < 150; step++) {
              const distToRim = Math.hypot(pl.pos.x - lv.cx, pl.pos.z - lv.cz) - lv.r;
              if (distToRim < minDist) minDist = distToRim;
              const doJump = !jumped && (distToRim <= 1.15 || step === 16);
              if (doJump) jumped = true;
              const hold = step < 90 && reachedAt < 0; // forward held until he lands on the next level (<= 1.5 s), then release to verify he never slides/falls back
              const down: Action[] = [];
              if (hold) down.push('forward');
              if (hold && sprint) down.push('sprint');
              if (jumped && step < 30) down.push('jump');
              const pressed: Action[] = doJump ? ['jump'] : [];
              sim.step(scriptedInput(down, pressed, [], yaw), 1 / 60);
              modes.add((pl as any).motor?.mode ?? '');
              if (pl.pos.y > maxY) maxY = pl.pos.y;
              if (reachedAt < 0 && step <= 90 && pl.pos.y >= lv.high + up - 0.15 && pl.motor.grounded) reachedAt = step / 60;
              if (reachedAt >= 0 && pl.pos.y < lv.high + up - 0.5) { fell = true; break; }
            }
            if (reachedAt >= 0 && !fell) upOk++;
            else {
              if (fell) fellBack++;
              if (lv.k === 2) failAngles.push(Math.round((a * 180) / Math.PI) * 1000 + (sprint ? 100 : 0) + (deg + 30));
              if (lv.k === 0 && total === 2) console.log(`TRACE lv1 deg=${Math.round(a*180/Math.PI)} run 0deg: start=(${sx.toFixed(1)},${(lv.low).toFixed(1)},${sz.toFixed(1)}) minDist=${minDist.toFixed(2)} maxY=${(maxY-up).toFixed(2)} modes=[${[...modes].join(',')}] end=(${pl.pos.x.toFixed(1)},${(pl.pos.y-up).toFixed(2)},${pl.pos.z.toFixed(1)})`);
            }
          }
        }
      }
      const pct = ((100 * upOk) / total).toFixed(1);
      console.log(`LEVEL ${lv.k + 1} (${lv.low}->${lv.high}, step=${(lv.high - lv.low).toFixed(2)}m): ${upOk}/${total} (${pct}%) up in <=1.5s, fellBack=${fellBack}`);
      expect(upOk / total, `level ${lv.k + 1} >= 95%`).toBeGreaterThanOrEqual(0.95);
      expect(fellBack, `level ${lv.k + 1} fellBack`).toBe(0);
    }
  });
});
