// THE IDLE ANSWER (the lead's ruling on the corner stall, traced on skilled seed 3 at the moved door: she stood 140 s,
// engaged, 4 m from a visible player, doing nothing — too close to cast, no dash out of the corner, no pillar): after
// EMPRESS_AI.stall.after s of starting nothing with him seen within stall.range m, she goes at him and cuts.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS_AI } from './empress';
import { court } from './testkit';

const ENVX: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
/** The traced pose: her pinned in her court's south-east corner, phase two, him 4 m west of her along the south wall,
 *  standing still (the bot's stand-off). Returns the seconds until she starts anything, and what. */
function traced(stallAfter: number): { t: number; act: string; idleMax: number } {
  const L = level();
  const f = L.forts.find((x) => x.bossSpawnId === L.spawns.enemies.find((s) => s.boss === 'dragonEmpress')!.id)!;
  const her = { x: f.courtyard.max.x - 1.1, z: f.courtyard.min.z + 2.7 };
  const him = { x: her.x - 4, z: her.z - 0.3 };
  const probe = court({ level: L });
  const gy = (x: number, z: number) => probe.sim.physics.groundHeight(x, z, 60).y;
  const w = court({ level: L, gates: 'swing', heavies: false, playerAt: { x: him.x, y: gy(him.x, him.z), z: him.z }, playerYaw: Math.PI / 2 });
  const E = w.empress as unknown as { pos: { x: number; y: number; z: number }; health: { hp: number; max: number }; debug(): { act: string }; stats: { idleMax: number }; dashCd: number };
  const was = EMPRESS_AI.stall.after;
  (EMPRESS_AI.stall as { after: number }).after = stallAfter;
  try {
    w.run(0.05);
    w.engage();
    w.run(0.2);
    // phase two (her health under half), placed in the corner, her dash still cooling (the trace: every dash refused)
    E.health.hp = Math.floor(E.health.max * 0.48);
    Object.assign(E.pos, { x: her.x, y: gy(her.x, her.z), z: her.z });
    Object.assign(w.player.pos, { x: him.x, y: gy(him.x, him.z), z: him.z });
    const t0 = w.sim.time;
    for (let i = 0; i < 60 * 10; i++) {
      w.step(scriptedInput([], [], [], Math.PI / 2));
      const a = E.debug().act;
      if (ENVX.TRACE === '1' && i % 60 === 0) console.log(`[trace] ${(w.sim.time - t0).toFixed(1)} act ${a} d ${Math.hypot(E.pos.x - w.player.pos.x, E.pos.z - w.player.pos.z).toFixed(2)} seen ${(E as any).seen} her (${E.pos.x.toFixed(2)}, ${E.pos.z.toFixed(2)})`);
      if (a !== 'move' && a !== 'dash' && a !== 'home') return { t: w.sim.time - t0, act: a, idleMax: E.stats.idleMax };
    }
    return { t: Infinity, act: E.debug().act, idleMax: E.stats.idleMax };
  } finally {
    (EMPRESS_AI.stall as { after: number }).after = was;
  }
}

describe('THE IDLE ANSWER: an engaged Empress never stands idle beside a visible player', () => {
  it('the traced corner (her pinned in the south-east corner, him 4 m off, still): she starts an attack within 3 s', { timeout: 120_000 }, () => {
    const r = traced(EMPRESS_AI.stall.after);
    console.log(`[stall] with the rule: she started ${r.act} after ${r.t.toFixed(2)} s (idle ${r.idleMax.toFixed(2)} s)`);
    expect(r.t).toBeLessThanOrEqual(3);
  });
  it('the same pose without the rule reproduces the stall (the test exercises the case): she starts nothing for 10 s', { timeout: 120_000 }, () => {
    const r = traced(Infinity);
    console.log(`[stall] without the rule: ${r.t === Infinity ? 'nothing started in 10 s' : `${r.act} after ${r.t.toFixed(2)} s`} (idle ${r.idleMax.toFixed(2)} s)`);
    expect(r.t).toBe(Infinity);
  });
});
