// THE REAL HALL (the Mechanics Lead's B1 + stage 1's pool): measured in the real hall (buildAscent's great hall, the
// bench bots on `realLevel`) — in its open centre his stage-1 chain's second cut killed 22 of 46 average stage-1 deaths.
//  · stage 1: cut 2 keeps cut 1's heading (MASTER_AI.stage1Cut2ReaimDeg = 0) — a player who stepped aside on cut 1 stays
//    out of it; its timing, tell, reach and damage are unchanged;
//  · stage 2: cut 2 still re-aims by up to MASTER_AI.reaimDeg (60°);
//  · stage 1's pool 320 (stage 2 440); `debugHp` splits in that proportion.
import { describe, expect, it } from 'vitest';
import { makeHit } from '../../shared/damage';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, pastPostRoar, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Start a chain; once cut 1 is out, move the player `swing` radians round him at the same distance; return the turn
 *  between cut 1's heading and cut 2's. */
function cut2Turn(stage2: boolean, swing: number): { turn: number; gapTicks: number } {
  const w = setupReal(at(0, 0, 3.2), masterSpawn(), templeHall());
  const m = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  if (stage2) {
    m.health.hp = 1;
    m.receiveHit(makeHit(p, m, { kind: 'swipe', heavy: false, damage: 999, knockback: 0 }), w.ctx());
    for (let i = 0; i < 400 && (m.breaking || m.state === 'roar'); i++) w.step();
    pastPostRoar(w);
  }
  m.cooldown = 0;
  expect(m.debugStartAttack('chain', w.ctx())).toBe(true);
  for (let i = 0; i < 120 && m.state !== 'chain'; i++) w.step();
  expect(m.state).toBe('chain');
  const h1 = m.cutYaw;
  // the player steps aside: `swing` round him, same distance
  const dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z;
  const c = Math.cos(swing), s = Math.sin(swing);
  p.pos.x = m.pos.x + dx * c + dz * s;
  p.pos.z = m.pos.z - dx * s + dz * c;
  let ticks = 0;
  for (; ticks < 60 && m.cutIndex === 0; ticks++) w.step();
  expect(m.cutIndex).toBe(1);
  return { turn: Math.abs(deg(wrap(m.cutYaw - h1))), gapTicks: ticks };
}

describe('the real hall: stage 1 cut 2 keeps cut 1 heading; stage 1 pool 320', () => {
  it('stage 1: a player who steps 80° aside after cut 1 — cut 2 goes where cut 1 went (0°); its timing unchanged', () => {
    const r = cut2Turn(false, (80 * Math.PI) / 180);
    console.log(`[realhall] stage 1: cut 2 turned ${r.turn.toFixed(2)}° from cut 1, ${r.gapTicks} ticks after it`);
    expect(MASTER_AI.stage1Cut2ReaimDeg).toBe(0);
    expect(r.turn).toBeLessThan(0.01);
    expect(r.gapTicks).toBe(Math.round(M.chain.gaps[0] * 60));
  });

  it('stage 2: the same sidestep — cut 2 still re-aims, up to MASTER_AI.reaimDeg', () => {
    const r = cut2Turn(true, (80 * Math.PI) / 180);
    console.log(`[realhall] stage 2: cut 2 turned ${r.turn.toFixed(2)}° from cut 1, ${r.gapTicks} ticks after it`);
    expect(r.turn).toBeGreaterThan(20);
    expect(r.turn).toBeLessThanOrEqual(MASTER_AI.reaimDeg + 0.01);
  });

  it("the pools: stage 1 320, stage 2 440; debugHp splits in that proportion", () => {
    const w = setupReal(at(0, 0, 2), masterSpawn(), templeHall());
    const m = w.master as B;
    expect(m.stagePool(1)).toBe(320);
    expect(m.stagePool(2)).toBe(440);
    expect(m.maxHp()).toBe(320);
    const w2 = setupReal(at(0, 0, 2), { ...masterSpawn(), debugHp: 76 }, templeHall());
    expect((w2.master as B).stagePool(1)).toBeCloseTo(32, 6);
    expect((w2.master as B).stagePool(2)).toBeCloseTo(44, 6);
  });
});
