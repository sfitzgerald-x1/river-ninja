// A FALL IS A WALL (the Opus re-review's B1 / B2: the real motor swam and water-jumped up the falls past the A2 and A3
// seals). With the river split at every fall (no surface interpolates down a face) and the falls' hazards
// (`ascentWaterHazards`: the lip's last 3 m, the pool under the face), the REAL player started in the water below a fall
// must never gain its lip: 60 seeded random runs per fall (sprint at the face, jumps, double jumps, air dashes, held
// jumps), seeds 1–3; plus the reviewer's fall legs as scripted regressions. "Gained" = standing or swimming upstream of the
// lip at ≥ the lip's surface − 0.5 m.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildAscentPreview, FALL_NEEDS_ZONE, type AscentFall } from '../../world/relief';
import { ascent1ADraft } from '../../world/relief.draft';
import type { Level } from '../../core/contract';

vi.setConfig({ testTimeout: 600_000 });
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = env.MEASURE === '1' ? 200 : 60;
// DRAFT: the structures coder's cut-1A points until layout v0.7 lands (the falls are the same in both)
const L = ascent1ADraft();

function fresh(lv: Level): { sim: Sim; player: Player } {
  const sim = new Sim(structuredClone(lv));
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player };
}
function input(yaw: number, o: { sprint?: boolean; jump?: boolean; holdJump?: boolean; dodge?: boolean }): InputState {
  const i = emptyInput();
  i.cameraYaw = yaw;
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  if (o.sprint !== false) {
    i.down.sprint = true;
    i.held.sprint = 1;
  }
  if (o.jump) {
    i.pressed.jump = true;
    i.down.jump = true;
  }
  if (o.holdJump) i.down.jump = true;
  if (o.dodge) {
    i.pressed.dodge = true;
    i.down.dodge = true;
  }
  return i;
}
/** Up the fall itself: upstream of the lip (along −dir, ≥ 0.5 m, within 12 m) over the channel (± its half-width + 1.5 m:
 *  a designed climb up the BANK beside a fall that is not a hard line is a route, not the water) at ≥ the lip − 0.5 m. */
function gained(f: AscentFall, p: Vec3): boolean {
  const along = -((p.x - f.lip.x) * f.dir.x + (p.z - f.lip.z) * f.dir.z);
  const across = Math.abs(-(p.x - f.lip.x) * f.dir.z + (p.z - f.lip.z) * f.dir.x);
  return along >= 0.5 && along <= 12 && across <= f.halfWidth + 1.5 && p.y >= f.lip.y - 0.5;
}
function startIn(sim: Sim, player: Player, at: Vec3, yaw: number): void {
  const w = sim.physics.waterAt(at.x, at.z);
  const y = w ? w.surfaceY - 0.6 : sim.physics.groundHeight(at.x, at.z, at.y + 3).y + 0.02;
  player.teleport({ x: at.x, y, z: at.z }, sim.context(emptyInput(), FIXED_DT), yaw);
  for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
}

/** One random run from the water below a fall: ≤ 6 s at the face. */
function randomRun(lv: Level, f: AscentFall, rng: Rng): { gained: boolean; peak: number } {
  const { sim, player } = fresh(lv);
  const m = player.motor;
  // a start IN the water below the fall (its surface within 1 m of the pool's)
  let at = { x: f.foot.x + f.dir.x * 2.5, y: f.foot.y, z: f.foot.z + f.dir.z * 2.5 };
  for (let k = 0; k < 30; k++) {
    const out = rng.range(2, 9);
    const side = rng.range(-f.halfWidth, f.halfWidth);
    const c = { x: f.foot.x + f.dir.x * out - f.dir.z * side, y: f.foot.y, z: f.foot.z + f.dir.z * out + f.dir.x * side };
    const w = sim.physics.waterAt(c.x, c.z);
    if (w && Math.abs(w.surfaceY - f.foot.y) < 1) {
      at = c;
      break;
    }
  }
  const toLip = yawOf({ x: f.lip.x - at.x, y: 0, z: f.lip.z - at.z });
  startIn(sim, player, at, toLip);
  let peak = -Infinity;
  let yaw = toLip;
  let next = 0;
  for (let t = 0; t < 6; t += FIXED_DT) {
    if (t >= next) {
      next = t + rng.range(0.2, 0.6);
      yaw = yawOf({ x: f.lip.x + rng.range(-4, 4) - m.pos.x, y: 0, z: f.lip.z + rng.range(-4, 4) - m.pos.z }) + rng.range(-0.4, 0.4);
    }
    const air = m.mode === 'air' || m.mode === 'airDash';
    const jump = rng.chance(air ? 0.05 : 0.12);
    const dodge = !jump && air && rng.chance(0.04);
    sim.step(input(yaw, { sprint: rng.chance(0.9), jump, dodge, holdJump: rng.chance(0.6) }), FIXED_DT);
    if (m.pos.y - f.foot.y > peak && env.TRAIL && m.pos.y - f.foot.y > 6) console.log(`PEAK (${f.lip.x.toFixed(0)},${f.lip.z.toFixed(0)}) t ${t.toFixed(2)} ${m.mode} at (${m.pos.x.toFixed(1)},${m.pos.y.toFixed(1)},${m.pos.z.toFixed(1)}) from (${at.x.toFixed(1)},${at.z.toFixed(1)}) hp ${player.health?.hp ?? '?'}`);
    peak = Math.max(peak, m.pos.y - f.foot.y);
    if (gained(f, m.pos)) {
      if (env.TRAIL) console.log(`GAIN (${f.lip.x.toFixed(0)},${f.lip.z.toFixed(0)}) start (${at.x.toFixed(1)},${at.z.toFixed(1)}) t ${t.toFixed(2)} ${m.mode} at (${m.pos.x.toFixed(1)},${m.pos.y.toFixed(1)},${m.pos.z.toFixed(1)}) hp ${player.health?.hp ?? '?'}`);
      return { gained: true, peak };
    }
  }
  return { gained: false, peak };
}

/** A scripted leg (the reviewer's form): from `start` W + Shift toward the waypoints, Space every n steps (held 8),
 *  a dash at step d. */
function leg(lv: Level, f: AscentFall, start: Vec3, way: [number, number][], every: number, dashAt: number | null, heading = 0): boolean {
  const { sim, player } = fresh(lv);
  const m = player.motor;
  startIn(sim, player, start, yawOf({ x: way[0][0] - start.x, y: 0, z: way[0][1] - start.z }) + heading);
  let w = 0;
  for (let s = 0; s < 900; s++) {
    if (w < way.length - 1 && Math.hypot(way[w][0] - m.pos.x, way[w][1] - m.pos.z) < 1.5) w++;
    const yaw = yawOf({ x: way[w][0] - m.pos.x, y: 0, z: way[w][1] - m.pos.z }) + heading;
    const k = s % every;
    sim.step(input(yaw, { jump: k === 0, holdJump: k < 8, dodge: dashAt !== null && s === dashAt }), FIXED_DT);
    if (gained(f, m.pos)) return true;
  }
  return false;
}

describe('a fall is a wall (real motor, from the water below each fall)', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: ${RUNS} random runs per fall never gain the lip; the reviewer's fall legs fail`, () => {
      const p = buildAscentPreview(L, seed);
      // (NOZONES=1: every deepWater zone stripped — the measurement of which falls need one; reported, not asserted)
      const lv = env.NOZONES === '1' ? { ...p.level, zones: p.level.zones.filter((z) => z.kind !== 'deepWater') } : p.level;
      const lines: string[] = [];
      for (const f of p.water.falls) {
        const rng = new Rng(seed * 7717 + Math.round(f.lip.z));
        let n = 0;
        let peak = -Infinity;
        for (let r = 0; r < RUNS; r++) {
          const res = randomRun(lv, f, rng);
          if (res.gained) n++;
          peak = Math.max(peak, res.peak);
        }
        lines.push(`(${f.lip.x.toFixed(0)}, ${f.lip.z.toFixed(0)}) ${f.drop.toFixed(1)} m: ${n}/${RUNS} gained, peak ${peak.toFixed(1)} m over the pool`);
        // (WATER NEVER HURTS: no zones at the falls — a fall ≥ FALL_NEEDS_ZONE is a wall to the motor on its own; a lower
        // one off the hard lines may be climbed: it skips nothing — reported)
        if (env.NOZONES !== '1' && (f.drop >= FALL_NEEDS_ZONE || f.boundary)) expect(n, `fall at (${f.lip.x.toFixed(1)}, ${f.lip.z.toFixed(1)})`).toBe(0);
      }
      // the reviewer's fall legs (seed 1's coordinates; the falls stand at the same points on every seed)
      const fall = (x: number, z: number) => p.water.falls.reduce((a, b) => (Math.hypot(b.lip.x - x, b.lip.z - z) < Math.hypot(a.lip.x - x, a.lip.z - z) ? b : a));
      const legs: [string, AscentFall, Vec3, [number, number][], number, number | null, number][] = [
        ['B1 leg 2 (52, 58)', fall(52, 58), { x: 46.69, y: 23.52, z: 58.58 }, [[50, 61], [53.7, 61.6]], 27, null, 0],
        ['B1 leg 4 (78, 106)', fall(78, 106), { x: 72.7, y: 33.8, z: 105.3 }, [[74.5, 106], [75, 110], [79.6, 112]], 15, 162, -0.01],
        ['B2 leg 2 (80, 165)', fall(80, 165), { x: 77.26, y: 43.42, z: 157.5 }, [[79.5, 169]], 26, 68, -0.07],
        ['B2 leg 4 (76, 200)', fall(76, 200), { x: 73.0, y: 56.8, z: 198.2 }, [[74.5, 201], [75.6, 204]], 11, 89, 0],
      ];
      for (const [name, f, start, way, every, dash, heading] of legs) {
        const ok = leg(lv, f, start, way, every, dash, heading);
        lines.push(`${name}: ${ok ? 'GAINED THE LIP' : 'held'}`);
        if (env.NOZONES !== '1' && (f.drop >= FALL_NEEDS_ZONE || f.boundary)) expect(ok, name).toBe(false);
      }
      console.log(`falls seed ${seed}: ${lines.join(' · ')}`);
    });
});
