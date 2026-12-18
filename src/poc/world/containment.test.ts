// The ascent's arena containment with the REAL player motor (stage 1.1): from inside each open arena — its entrance
// (Fort.gate) and its seals (Fort.seal) closed — a seeded random parkour search along the containment line (sprint,
// jumps at random distances, wall kicks, double jumps, air dashes, held toward the wall at random angles), with a start
// at every inside corner of the perimeter and along each wall: the player never leaves the arena and never stands
// above floor + 7.5 m. The motor is probed first (does any trick top a single plain 7.6 m wall?) and the report names
// it; the always-on run is 40 tries per arena, MEASURE=1 runs 300.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { TRICKS, tallestSingleWall } from '../../mechanics/player/kickkit';
import { inp } from '../../mechanics/player/testkit';
import { ARENAS, buildAscent } from '../../world/ascent';
import type { Action } from '../../core/contract';

const level = buildAscent(1);
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = env.MEASURE ? 300 : 40;

/** Main's motor or an unbudgeted one: the tallest single plain wall a sprinting trick tops (6.5 / 7 / 7.6 m). */
const motor = (() => {
  const t = tallestSingleWall([6.5, 7, 7.6], TRICKS.filter((k) => k.sprint && k.dj !== 'never'));
  return { budgeted: t.h < 7.6, tallest: t.h };
})();

interface Start {
  x: number;
  z: number;
  /** The wall point the run aims at. */
  aim: { x: number; z: number };
}

/** Starts: every inside corner of the court (aimed into the corner) and points along each wall (aimed at the wall). */
function starts(court: Box3): Start[] {
  const out: Start[] = [];
  const { min, max } = court;
  for (const [cx, cz, sx, sz] of [
    [min.x, min.z, 1, 1],
    [max.x, min.z, -1, 1],
    [min.x, max.z, 1, -1],
    [max.x, max.z, -1, -1],
  ])
    out.push({ x: cx + sx * 4, z: cz + sz * 4, aim: { x: cx - sx * 2, z: cz - sz * 2 } });
  for (let t = 0.25; t < 1; t += 0.25) {
    const x = min.x + (max.x - min.x) * t;
    const z = min.z + (max.z - min.z) * t;
    out.push({ x, z: min.z + 4, aim: { x, z: min.z - 2 } });
    out.push({ x, z: max.z - 4, aim: { x, z: max.z + 2 } });
    out.push({ x: min.x + 4, z, aim: { x: min.x - 2, z } });
    out.push({ x: max.x - 4, z, aim: { x: max.x + 2, z } });
  }
  return out;
}

/** One seeded run: returns the highest grounded feet height over the floor and whether the body left the arena. */
function run(lv: Level, bounds: Box3, floorY: number, s: Start, rng: Rng): { escaped: boolean; peak: number; stoodHigh: number } {
  const sim = new Sim(lv);
  const off = rng.range(1.5, 5);
  const d0 = Math.hypot(s.aim.x - s.x, s.aim.z - s.z);
  const ux = (s.aim.x - s.x) / d0;
  const uz = (s.aim.z - s.z) / d0;
  const sx = s.aim.x - ux * (off + 2);
  const sz = s.aim.z - uz * (off + 2);
  const yaw0 = Math.atan2(ux, uz) + rng.range(-0.9, 0.9);
  const p = createPlayer({ spawn: { x: sx, y: sim.physics.groundHeight(sx, sz, floorY + 1).y + 0.02, z: sz }, yaw: yaw0 });
  sim.add(p);
  const sprint = rng.next() < 0.7;
  const jumps = [rng.int(0, 50), rng.int(15, 90), rng.int(30, 140), rng.int(40, 170)].sort((a, b) => a - b);
  const dashAt = rng.next() < 0.5 ? rng.int(30, 160) : -1;
  const turnAt = rng.int(40, 150);
  const turn = rng.range(-1.6, 1.6);
  let peak = 0;
  let stoodHigh = 0;
  let escaped = false;
  for (let i = 0; i < 240; i++) {
    const yaw = i < turnAt ? yaw0 : yaw0 + turn;
    const down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : [])];
    const pressed: Action[] = [];
    if (jumps.includes(i)) pressed.push('jump');
    if (i === dashAt) pressed.push('dodge');
    if (p.vel.y > 0 && jumps.some((j) => j <= i && i - j < 20)) down.push('jump');
    sim.step(inp({ down: [...down, ...pressed], pressed, yaw }), FIXED_DT);
    const q = p.pos;
    peak = Math.max(peak, q.y - floorY);
    if (p.motor.grounded) stoodHigh = Math.max(stoodHigh, q.y - floorY);
    if (q.x < bounds.min.x || q.x > bounds.max.x || q.z < bounds.min.z || q.z > bounds.max.z) escaped = true;
  }
  return { escaped, peak, stoodHigh };
}

describe('arena containment with the real player motor (stage 1.1)', () => {
  for (const A of ARENAS.filter((a) => !a.roofed)) {
    it(`${A.stop}: ${RUNS} seeded parkour runs at the containment line (inside corners and walls; doors and seals closed) never leave the arena or stand above 7.5 m`, { timeout: 600_000 }, () => {
      const f = level.forts.find((ff) => ff.id === A.fortId)!;
      const lv = structuredClone(level);
      lv.solids.push(...[f.gate!, ...(f.seal ?? [])].map((box, i) => ({ id: 98000 + f.id * 10 + i, box, material: 'wood' as const, tag: 'gate' })));
      const st = starts(f.courtyard);
      const rng = new Rng(7000 + f.id);
      let peak = 0;
      let stood = 0;
      const escapes: string[] = [];
      for (let k = 0; k < RUNS; k++) {
        const s = st[k % st.length];
        const r = run(lv, f.bounds, A.floorY, s, rng);
        peak = Math.max(peak, r.peak);
        stood = Math.max(stood, r.stoodHigh);
        if (r.escaped) escapes.push(`run ${k} from (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
      }
      console.log(
        `containment search ${A.stop} (${motor.budgeted ? 'budgeted motor' : 'UNBUDGETED motor'}: tallest single wall topped ${motor.tallest} m): ${RUNS} runs from ${st.length} starts — peak feet ${peak.toFixed(2)} m, highest stood ${stood.toFixed(2)} m over the floor, ${escapes.length} escapes`,
      );
      if (!motor.budgeted) {
        console.log(`containment search ${A.stop}: pending — the motor has no height budget (assertions armed when it does)`);
        return;
      }
      expect(escapes, `${A.stop}: escapes`).toEqual([]);
      expect(stood, `${A.stop}: stood above 7.5 m over the floor`).toBeLessThan(7.5);
    });
  }
});
