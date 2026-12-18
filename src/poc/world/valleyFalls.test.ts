// A FALL IS A WALL in the river valley (the terrain coder's check, on the valley): with the river split at its falls, the
// REAL player started in the water below each fall never gains its lip — 30 seeded random runs per fall (sprint at the
// face, jumps, double jumps, air dashes, held jumps). "Gained" = standing or swimming upstream of the lip, over the channel,
// at ≥ the lip's surface − 0.5 m.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Fall, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildRiverValley } from '../../world/riverValley';

const RUNS = 30;

function fresh(lv: Level): { sim: Sim; player: Player } {
  const sim = new Sim(structuredClone(lv));
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player };
}
function input(yaw: number, o: { sprint: boolean; jump: boolean; holdJump: boolean; dodge: boolean }): InputState {
  const i = emptyInput();
  i.cameraYaw = yaw;
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  if (o.sprint) {
    i.down.sprint = true;
    i.held.sprint = 1;
  }
  if (o.jump) (i.pressed.jump = true), (i.down.jump = true);
  if (o.holdJump) i.down.jump = true;
  if (o.dodge) (i.pressed.dodge = true), (i.down.dodge = true);
  return i;
}
function gained(f: Fall, p: Vec3): boolean {
  const along = -((p.x - f.lip.x) * f.dir.x + (p.z - f.lip.z) * f.dir.z);
  const across = Math.abs(-(p.x - f.lip.x) * f.dir.z + (p.z - f.lip.z) * f.dir.x);
  return along >= 0.5 && along <= 12 && across <= f.halfWidth + 1.5 && p.y >= f.lip.y - 0.5;
}

function randomRun(lv: Level, f: Fall, rng: Rng): { gained: boolean; peak: number } {
  const { sim, player } = fresh(lv);
  const m = player.motor;
  let at = { x: f.foot.x + f.dir.x * 3, y: f.foot.y, z: f.foot.z + f.dir.z * 3 };
  for (let k = 0; k < 30; k++) {
    const out = rng.range(2, 9);
    const side = rng.range(-f.halfWidth, f.halfWidth);
    const c = { x: f.foot.x + f.dir.x * out - f.dir.z * side, y: f.foot.y, z: f.foot.z + f.dir.z * out + f.dir.x * side };
    const w = sim.physics.waterAt(c.x, c.z);
    if (w && Math.abs(w.surfaceY - f.foot.y) < 1.5) {
      at = c;
      break;
    }
  }
  const w = sim.physics.waterAt(at.x, at.z);
  const y = w ? w.surfaceY - 0.6 : sim.physics.groundHeight(at.x, at.z, at.y + 3).y + 0.02;
  const toLip = yawOf({ x: f.lip.x - at.x, y: 0, z: f.lip.z - at.z });
  player.teleport({ x: at.x, y, z: at.z }, sim.context(emptyInput(), FIXED_DT), toLip);
  for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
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
    peak = Math.max(peak, m.pos.y - f.foot.y);
    if (gained(f, m.pos)) return { gained: true, peak };
  }
  return { gained: false, peak };
}

describe('a fall is a wall in the river valley (real motor, from the pool below each fall)', () => {
  it(`${RUNS} random runs per fall never gain the lip`, { timeout: 600_000 }, () => {
    const lv = buildRiverValley(1);
    expect(lv.falls?.length).toBeGreaterThan(0);
    for (const f of lv.falls!) {
      const rng = new Rng(7717 + Math.round(f.lip.z));
      let n = 0;
      let peak = -Infinity;
      for (let r = 0; r < RUNS; r++) {
        const res = randomRun(lv, f, rng);
        if (res.gained) n++;
        peak = Math.max(peak, res.peak);
      }
      console.log(`valley fall (${f.lip.x.toFixed(0)}, ${f.lip.z.toFixed(0)}) ${f.drop.toFixed(1)} m: ${n}/${RUNS} gained, peak ${peak.toFixed(1)} m over the pool`);
      expect(n).toBe(0);
    }
  });
});
