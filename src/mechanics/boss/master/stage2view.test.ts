// STAGE 2 LOOKS LIKE STAGE 2 (Sol's play of 370c956): no behaviour change, three things published —
//  · the HUD's stage: `bossInfo().stage` 1 from engagement, 2 from the breaking tick (with armourCracked, bossPhase 3 and
//    stage 2's pool), through the kneel and the roar, 1 again after a reset;
//  · the rage: `enragedT` absent through stage 1 and the kneel, MASTER_AI.stage2.rageShown on every tick from the roar's
//    first tick while he lives — a stage-2 stagger or vanish never drops it (VFX reads present → absent as "rage spent");
//  · `heavyCut` (stringcut.test): true on his tell only when the cut will carry the string's 3 pips.
import { describe, expect, it } from 'vitest';
import { makeHit } from '../../shared/damage';
import { buildHudView } from '../../shared/enemy';
import { masterFight } from './bots';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;

describe('stage 2 is published', () => {
  it("the HUD's stage: 1 before the break, 2 from the breaking tick through the kneel and the roar, 1 after a reset", () => {
    const w = setupReal(at(0, 0, 2), masterSpawn(), templeHall());
    const b = w.master as B;
    const p = w.player as B;
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    expect(b.bossInfo().stage).toBe(1);
    expect(b.view().enragedT).toBeUndefined();
    b.health.hp = 1;
    b.receiveHit(makeHit(p, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
    // the breaking tick: stage 2 with armourCracked, bossPhase 3 and stage 2's pool, all at once
    expect(b.bossInfo().stage).toBe(2);
    expect(b.bossInfo().phase).toBe(3);
    expect(b.view().armourCracked).toBe(true);
    expect(b.maxHp()).toBe(b.stagePool(2));
    const hud = buildHudView([p, b], p);
    expect(hud.boss?.stage).toBe(2);
    expect(hud.boss?.maxHp).toBe(b.stagePool(2));
    const states: string[] = [];
    for (let i = 0; i < 400 && (b.breaking || b.state === 'roar' || states.length === 0); i++) {
      w.step();
      states.push(b.state);
      expect(b.bossInfo().stage).toBe(2);
    }
    expect(states).toContain('stagger');
    expect(states).toContain('roar');
    console.log(`[stage2view] HUD on the breaking tick: boss.stage ${hud.boss?.stage}, hp ${hud.boss?.hp}/${hud.boss?.maxHp}; states after: ${[...new Set(states)].join(' → ')}`);
    // a reset (the player's death): stage 1 again, the rage gone
    p.health.hp = 0;
    for (let i = 0; i < 600 && b.bossInfo().stage === 2; i++) w.step();
    expect(b.bossInfo().stage).toBe(1);
    expect(b.view().enragedT).toBeUndefined();
  });

  it('the rage: absent in stage 1 and the kneel; from the roar\'s first tick on EVERY tick of stage 2 while he lives', () => {
    let fights = 0;
    let s2ticks = 0;
    const rows: string[] = [];
    for (const seed of [1, 2, 3, 4]) { // (four whole seeded fights: cheaper than six, still ≥ 2 that reach stage 2)
      let roarAt = -1;
      let tick = 0;
      let reached = false;
      const bad: string[] = [];
      const statesWithRage = new Set<string>();
      masterFight('decent', seed, {
        abilities: { berserk: true, fire: true, phase: true },
        onStep: (m) => {
          tick++;
          const b = m as B;
          const v = b.view();
          const stage = b.bossInfo().stage;
          if (stage === 2) reached = true;
          if (stage === 2 && roarAt < 0 && b.state === 'roar') roarAt = tick;
          const want = stage === 2 && roarAt >= 0 && b.alive();
          if (want !== (v.enragedT !== undefined)) bad.push(`t${tick} stage ${stage} ${b.state} alive ${b.alive()} enragedT ${v.enragedT}`);
          if (v.enragedT !== undefined) {
            expect(v.enragedT).toBe(MASTER_AI.stage2.rageShown);
            statesWithRage.add(b.state);
            s2ticks++;
          }
        },
      });
      if (!reached) continue;
      fights++;
      rows.push(`seed ${seed}: roar @t${roarAt}, rage on in ${[...statesWithRage].sort().join('/')}`);
      expect(bad, bad.slice(0, 3).join(' | ')).toEqual([]);
    }
    console.log(`[stage2view] ${fights} fights reached stage 2, ${s2ticks} raging ticks · ${rows.join(' · ')}`);
    expect(fights).toBeGreaterThanOrEqual(2);
  }, 120_000); // (whole seeded fights: sized for a loaded gate machine)
});
