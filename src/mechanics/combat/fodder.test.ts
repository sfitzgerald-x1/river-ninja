// FODDER KILL REWARDS (Mechanics Lead 7515e671 / 20d832f9): an enemy marked `fodder` (`actor.fodder` or
// `EnemySpawn.fodder`) gives a quarter (0.25) of a full kill's ability spill (Fire, Berserk, Phase) and a quarter of
// a streak step (4 fodder = 1 whole streak step), while still counting as a whole kill in score (`playerKill`).
// Unmarked enemies and levels without fodder behave step-for-step identically to main.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY, REWARD } from '../shared/tuning';
import { AT, dummy, makeArena, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };

const view = (w: Arena, pressed: Action[] = [], held: Action[] = []): InputState => {
  const i = scriptedInput(held, pressed);
  const c = chestOf(w.p);
  i.cameraYaw = 0;
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraPos = { x: c.x, y: c.y + 0.6, z: c.z - 4.5 };
  return i;
};

const ev = (w: Arena, type: string): Record<string, unknown>[] => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);

function setup(spawns: EnemySpawn[] = [], actorCount = 0, actorFodder?: boolean): Arena {
  const dummies = Array.from({ length: actorCount }, (_, k) => {
    const id = 50 + k;
    return dummy(id, AT(-20, 4 + k * 0.5), { hp: 20, awareness: 'alert' });
  });
  const w = makeArena(real, AT(-20, 0), 0, dummies, (l: Level) => {
    l.spawns.enemies.unshift(...spawns);
  });
  for (const d of w.ds) {
    d.update = () => {};
    if (actorFodder !== undefined) (d as unknown as { fodder?: boolean }).fodder = actorFodder;
  }
  w.kit.combat.grantAbility('berserk');
  w.kit.combat.grantAbility('fire');
  w.kit.combat.grantAbility('phase');
  w.settle();
  w.clear();
  return w;
}

/** Deliver one lethal player hit on dummy `k` (default kind 'swipe') and advance one step so combat processes onKill. */
function kill(w: Arena, k: number, kind: 'swipe' | 'finisher' | 'assassination' = 'swipe'): void {
  const d = w.ds[k];
  const ctx = w.sim.context(view(w), FIXED_DT);
  const res = deliverHit(ctx, d, makeHit(w.p, d, { kind, damage: 999, knockback: 0 }));
  expect(res.killed, `dummy ${d.id} killed`).toBe(true);
  w.step(view(w));
}

describe('fodder kills: quarter spill and quarter streak, whole score kill', () => {
  useDepth(ALL_ON);

  it('four fodder kills fill exactly what one ordinary kill fills (Fire, Berserk, Phase, and streak), while score counts all four', () => {
    // Compare 1 ordinary kill vs 4 fodder kills from identical depleted ability states:
    // (a) ordinary swipe at tier 0 (Fire spill) and at tier 2 (Fire + Berserk spill), plus finisher (×2 + Phase + Berserk)
    const runBatch = (fodder: boolean, n: number, kind: 'swipe' | 'finisher', startTier2: boolean) => {
      const w = setup([], n + (startTier2 ? 6 : 0), undefined);
      for (let i = 0; i < (startTier2 ? 6 : 0); i++) kill(w, i);
      for (let i = startTier2 ? 6 : 0; i < w.ds.length; i++) (w.ds[i] as unknown as { fodder?: boolean }).fodder = fodder;
      // Put all three abilities mid-recharge so every second of spill is observed cleanly
      const ab = w.kit.combat.ab;
      ab.fireCharges = 0;
      ab.fireRecharge = ABILITY.fire.recharge;
      ab.berserkLeft = 0;
      ab.berserkCd = ABILITY.berserk.cooldown;
      ab.berserkSpillTaken = 0;
      ab.phaseCharge = 0;
      ab.phaseSince = 0;
      w.clear();
      const base = startTier2 ? 6 : 0;
      for (let i = 0; i < n; i++) kill(w, base + i, kind);
      const spills = ev(w, 'inkSpill') as { fire: number; phase: number; berserk: number }[];
      const sum = (key: 'fire' | 'phase' | 'berserk') => spills.reduce((s, e) => s + e[key], 0);
      return {
        fire: sum('fire'),
        berserk: sum('berserk'),
        phase: sum('phase'),
        streak: w.kit.combat.streak.count,
        killsEmitted: ev(w, 'playerKill').length,
      };
    };

    const oneOrd = runBatch(false, 1, 'swipe', false);
    const fourFod = runBatch(true, 4, 'swipe', false);
    expect(fourFod.fire).toBeCloseTo(oneOrd.fire, 10);
    expect(fourFod.berserk).toBeCloseTo(oneOrd.berserk, 10);
    expect(fourFod.phase).toBeCloseTo(oneOrd.phase, 10);
    expect(fourFod.streak).toBe(oneOrd.streak);
    expect(fourFod.killsEmitted).toBe(4); // score counts every fodder kill as a whole kill

    // At tier 2 (ordinary kills spill Berserk too): 4 fodder === 1 ordinary to the figure
    const oneT2 = runBatch(false, 1, 'swipe', true);
    const fourT2 = runBatch(true, 4, 'swipe', true);
    expect(fourT2.fire).toBeCloseTo(oneT2.fire, 10);
    expect(fourT2.berserk).toBeCloseTo(oneT2.berserk, 10);
    expect(fourT2.berserk).toBeGreaterThan(0);
    expect(fourT2.streak).toBe(oneT2.streak);

    // Finishers keep their ×2 doubling: 4 fodder finishers === 1 ordinary finisher across Fire, Berserk, and Phase
    const oneFin = runBatch(false, 1, 'finisher', false);
    const fourFin = runBatch(true, 4, 'finisher', false);
    expect(fourFin.fire).toBeCloseTo(oneFin.fire, 10);
    expect(fourFin.berserk).toBeCloseTo(oneFin.berserk, 10);
    expect(fourFin.phase).toBeCloseTo(oneFin.phase, 10);
    expect(fourFin.streak).toBe(oneFin.streak);
  });

  it('fifteen fodder in 30 s unhurt never outpace six ordinary kills today (Fire spill 8.25 s vs 15 s; 24 fodder matches 6 ordinary to the figure)', () => {
    // Simulate 30 s with kills spaced evenly, keeping Fire below cap so every second of time + spill counts cleanly
    const paceIn30s = (count: number, fodder: boolean) => {
      const w = setup([], count, fodder);
      const ab = w.kit.combat.ab;
      // Start Berserk on cooldown (as if just finished) and Fire empty to measure total recharge in 30 s
      ab.fireCharges = 0;
      ab.fireRecharge = ABILITY.fire.recharge;
      ab.berserkLeft = 0;
      ab.berserkCd = ABILITY.berserk.cooldown;
      ab.berserkSpillTaken = 0;
      w.clear();
      const totalSteps = Math.round(30 / FIXED_DT);
      const killAt = new Set(Array.from({ length: count }, (_, i) => Math.max(1, Math.round(((i + 1) * totalSteps) / (count + 1)))));
      let next = 0;
      let fireSpill = 0;
      let berserkSpill = 0;
      for (let step = 1; step <= totalSteps; step++) {
        // Keep a full charge slot open so Fire recharge never clips against the 3-charge ceiling during measurement
        if (ab.fireCharges >= 2) ab.spendFire(1);
        if (killAt.has(step) && next < count) {
          const d = w.ds[next++];
          deliverHit(w.sim.context(view(w), FIXED_DT), d, makeHit(w.p, d, { kind: 'swipe', damage: 999, knockback: 0 }));
        }
        w.step(view(w));
      }
      for (const s of ev(w, 'inkSpill') as { fire: number; berserk: number }[]) {
        fireSpill += s.fire;
        berserkSpill += s.berserk;
      }
      return {
        fireSpill,
        fireChargesIn30s: (30 + fireSpill) / ABILITY.fire.recharge,
        berserkSpill,
        streak: w.kit.combat.streak.count,
      };
    };

    const sixOrd = paceIn30s(6, false);
    const fifteenFod = paceIn30s(15, true);
    const twentyFourFod = paceIn30s(24, true);

    expect(sixOrd.fireSpill).toBeCloseTo(15.0, 6);
    expect(sixOrd.fireChargesIn30s).toBeCloseTo(45 / 7, 6);
    expect(sixOrd.berserkSpill).toBe(0);

    // 15 fodder = 3.75 full kills (12 at tier 0 = 6.0 s + 3 at tier 1 = 2.25 s = 8.25 s Fire spill -> 5.46 charges/30 s)
    // Strictly slower than 6 ordinary kills (6.43 charges/30 s), and 0 s Berserk spill (vs 13.0 charges / 12 s Berserk unquartered)
    expect(fifteenFod.fireSpill).toBeCloseTo(8.25, 6);
    expect(fifteenFod.fireChargesIn30s).toBeLessThanOrEqual(sixOrd.fireChargesIn30s);
    expect(fifteenFod.berserkSpill).toBe(0);
    expect(fifteenFod.streak).toBe(3);

    // 24 fodder (= 6 × 4) matches 6 ordinary kills to the exact figure
    expect(twentyFourFod.fireSpill).toBeCloseTo(sixOrd.fireSpill, 6);
    expect(twentyFourFod.fireChargesIn30s).toBeCloseTo(sixOrd.fireChargesIn30s, 6);
    expect(twentyFourFod.berserkSpill).toBe(0);
    expect(twentyFourFod.streak).toBe(6);
  });

  it('the streak after eight fodder kills is 2 (not 8), and taking damage clears partial fodder progress', () => {
    const w = setup([], 14, true);
    for (let i = 0; i < 8; i++) kill(w, i);
    expect(w.kit.combat.streak.count).toBe(2);
    expect(w.kit.combat.streak.best).toBe(2);
    expect(w.kit.combat.streak.tier).toBe(0);
    expect(ev(w, 'streak')).toEqual([
      { count: 1, tier: 0 },
      { count: 2, tier: 0 },
    ]);
    // 2 more fodder kills (2/4 partial progress), then take a hit: resets both count and partial progress
    kill(w, 8);
    kill(w, 9);
    expect(w.kit.combat.streak.count).toBe(2);
    deliverHit(w.sim.context(view(w), FIXED_DT), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'enemySlash', damage: 1, knockback: 0 }));
    w.step(view(w));
    expect(w.kit.combat.streak.count).toBe(0);
    // 3 more fodder kills after the hit must stay at count 0 (the earlier 2/4 did not survive the hit)
    kill(w, 10);
    kill(w, 11);
    kill(w, 12);
    expect(w.kit.combat.streak.count).toBe(0);
    // 4th fodder kill after the hit advances count to 1
    kill(w, 13);
    expect(w.kit.combat.streak.count).toBe(1);
  });

  it('unmarked enemy counts in full; both actor.fodder and EnemySpawn.fodder fallback apply quarter credit', () => {
    // 50: unmarked; 51: marked only on EnemySpawn (no actor.fodder property); 52: marked on actor.fodder (no spawn entry)
    const spawns: EnemySpawn[] = [
      { id: 50, kind: 'ninja', pos: AT(-20, 4), yaw: 0, groupId: 1 },
      { id: 51, kind: 'ninja', pos: AT(-20, 4.5), yaw: 0, groupId: 1, fodder: true },
    ];
    const w = setup(spawns, 3);
    (w.ds[2] as unknown as { fodder?: boolean }).fodder = true;
    const ab = w.kit.combat.ab;

    // Kill 50 (unmarked): full 2.0 s Fire spill and +1 streak
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    kill(w, 0);
    expect((ev(w, 'inkSpill')[0] as { fire: number }).fire).toBeCloseTo(REWARD.spill.fire, 10);
    expect(w.kit.combat.streak.count).toBe(1);

    // Kill 51 (EnemySpawn.fodder fallback only): 0.25 × 2.0 = 0.5 s Fire spill, streak stays 1
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    kill(w, 1);
    expect((ev(w, 'inkSpill')[0] as { fire: number }).fire).toBeCloseTo(REWARD.spill.fire * 0.25, 10);
    expect(w.kit.combat.streak.count).toBe(1);

    // Kill 52 (actor.fodder directly): 0.25 × 2.0 = 0.5 s Fire spill, streak stays 1
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    kill(w, 2);
    expect((ev(w, 'inkSpill')[0] as { fire: number }).fire).toBeCloseTo(REWARD.spill.fire * 0.25, 10);
    expect(w.kit.combat.streak.count).toBe(1);
  });

  it('non-fodder parity: a six-kill fight with no fodder spawns produces the exact main streak and spill sequence', () => {
    const w = setup([], 6);
    const ab = w.kit.combat.ab;
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    for (let i = 0; i < 6; i++) {
      if (ab.fireCharges >= ABILITY.fire.charges) ab.spendFire(1);
      kill(w, i);
    }
    expect(ev(w, 'streak')).toEqual([
      { count: 1, tier: 0 },
      { count: 2, tier: 0 },
      { count: 3, tier: 1 },
      { count: 4, tier: 1 },
      { count: 5, tier: 1 },
      { count: 6, tier: 2 },
    ]);
    expect((ev(w, 'inkSpill') as { fire: number }[]).map((e) => e.fire)).toEqual([2, 2, 2, 3, 3, 3]);
    expect(ev(w, 'playerKill')).toHaveLength(6);
  });

  it('drill yard (Battle.yard): a marked fodder kill counts as a whole kill for spill and streak; without yard it stays a quarter', () => {
    const yardSpawns: EnemySpawn[] = [
      { id: 50, kind: 'ninja', pos: AT(-20, 4), yaw: 0, groupId: 77, fodder: true },
      { id: 51, kind: 'ninja', pos: AT(-20, 4.5), yaw: 0, groupId: 78, fodder: true },
    ];
    const w = setup(yardSpawns, 2);
    (w.sim.level as { battles?: unknown[] }).battles = [
      { groupId: 77, members: [50], active: 1, gap: 0.5, yard: { blocks: [{ leader: 50, ranks: [] }], raiseSec: 0.5, waysPerStep: 0 } },
      { groupId: 78, members: [51], active: 1, gap: 0.5 },
    ];
    (w.ds[0] as unknown as { fodder?: boolean; groupId?: number }).fodder = true;
    (w.ds[0] as unknown as { groupId?: number }).groupId = 77;
    (w.ds[1] as unknown as { fodder?: boolean; groupId?: number }).fodder = true;
    (w.ds[1] as unknown as { groupId?: number }).groupId = 78;
    const ab = w.kit.combat.ab;

    // Group 77 (Battle.yard): full 2.0 s Fire spill and +1 whole streak
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    kill(w, 0);
    expect((ev(w, 'inkSpill')[0] as { fire: number }).fire).toBeCloseTo(REWARD.spill.fire, 10);
    expect(w.kit.combat.streak.count).toBe(1);

    // Group 78 (no Battle.yard): quarter 0.5 s Fire spill and streak stays 1 (1/4 partial step)
    ab.fireCharges = 0;
    ab.fireRecharge = ABILITY.fire.recharge;
    w.clear();
    kill(w, 1);
    expect((ev(w, 'inkSpill')[0] as { fire: number }).fire).toBeCloseTo(REWARD.spill.fire * 0.25, 10);
    expect(w.kit.combat.streak.count).toBe(1);
  });
});
