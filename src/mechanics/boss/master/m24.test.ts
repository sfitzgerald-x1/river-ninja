// Master M2.4: the start exemption of the fire flood covers only the patches burning the player's FEET (and only until
// the route leaves them); his own travel stops at the player's body; one admission rule for every feint, each one
// queuing a full chain.
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3, distXZ } from '../../../core/math';
import { emptyInput } from '../../../core/input';
import { fireField } from '../../shared/fire';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { fireLeavesPath } from '../../shared/firepath';
import { MASTER_AI } from './master';
import { at, engage, pastEngageBeat, MASTER_ID, masterSpawn, setup, setupReal, solid, templeHall } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = { debugStartAttack(k: string, c: unknown): boolean; state: string; pathSurvives(c: unknown, at: unknown): boolean };

/** A 16 × 16 m room split by a thin wall at z = 0 with TWO 2 m doorways (x ∈ [−5, −3] and [3, 5]). */
function twoDoors() {
  const level = templeHall();
  level.forts = [];
  level.solids = [
    solid(box3(-8, 0, -8, 8, 3, -7.8)),
    solid(box3(-8, 0, 7.8, 8, 3, 8)),
    solid(box3(-8.2, 0, -8, -8, 3, 8)),
    solid(box3(8, 0, -8, 8.2, 3, 8)),
    solid(box3(-8, 0, -0.1, -5, 3, 0.1)),
    solid(box3(-3, 0, -0.1, 3, 3, 0.1)),
    solid(box3(5, 0, -0.1, 8, 3, 0.1)),
  ];
  return level;
}
const rect = { x0: -8, z0: -8, x1: 8, z1: 8 };

describe('M2.4: the start exemption', () => {
  it('BLOCKER: the LEFT doorway burns, the player stands just OUTSIDE that patch — the RIGHT doorway may not be lit', () => {
    const w = setup(at(-4.1, 0, -0.9), masterSpawn(at(0, 0, 5)), twoDoors());
    w.run(0.05);
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: MASTER_ID, faction: 'enemy', pos: at(-4, 0, 1.4), radius: M.fire.patchRadius, duration: 30, hitKind: 'enemyFire' });
    expect(fire.burns(w.ctx(), w.player.pos, 'player')).toBe(false); // his feet are clear
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true); // round through the right doorway
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect, candidate: { pos: at(4, 0, 0), radius: M.fire.patchRadius } })).toBe(false);
    expect((w.master as unknown as Priv).pathSurvives(w.ctx(), at(4, 0, 0))).toBe(false);
  });
  it('a player standing IN a patch may walk out of it (only until the route leaves it); another patch still blocks', () => {
    const w = setup(at(-4, 0, -0.6), masterSpawn(at(0, 0, 5)), twoDoors());
    w.run(0.05);
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: MASTER_ID, faction: 'enemy', pos: at(-4, 0, -1.0), radius: 1.2, duration: 30, hitKind: 'enemyFire' });
    expect(fire.burns(w.ctx(), w.player.pos, 'player')).toBe(true);
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true); // out of his own patch, then on
    // both doorways burning (the right one NOT under him): no route
    fire.ignite(w.ctx(), { ownerId: MASTER_ID, faction: 'enemy', pos: at(4, 0, 0), radius: 1.6, duration: 30, hitKind: 'enemyFire' });
    fire.ignite(w.ctx(), { ownerId: MASTER_ID, faction: 'enemy', pos: at(-4, 0, 1.6), radius: 1.4, duration: 30, hitKind: 'enemyFire' });
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(false);
  });
});

describe('M2.4: his travel stops at the player\'s body', () => {
  it('200 chain runs (standing, and walking toward him): his travel never closes the gap; a walking player overlaps ≤ 8 cm in passing', () => {
    let worst = Infinity;
    const worstBy = [Infinity, Infinity];
    let worstState = '';
    for (let k = 0; k < 200; k++) {
      const walk = k % 2 === 1;
      const dist = 1.6 + (k % 10) * 0.2;
      const w = setupReal(at(((k * 7) % 5) * 0.2 - 0.4, 0, 6 - dist));
      w.run(0.05);
      engage(w);
      (w.master as unknown as Priv).debugStartAttack('chain', w.ctx());
      const pr = (w.player.bounds().max.x - w.player.bounds().min.x) / 2;
      for (let i = 0; i < steps(M.chain.telegraph + 0.5); i++) {
        const p = w.player.pos;
        const b = w.master.pos;
        w.step(walk ? { ...emptyInput(), move: { x: 0, y: 0.5 }, cameraYaw: Math.atan2(b.x - p.x, b.z - p.z) } : emptyInput());
        const g = distXZ(w.master.pos, w.player.pos) - (0.45 + pr);
        if (g < worst) worstState = `${walk ? 'walk' : 'stand'} ${(w.master as unknown as Priv).state} k${k} f${i} anim ${w.player.view().anim}`;
        worst = Math.min(worst, g);
        worstBy[walk ? 1 : 0] = Math.min(worstBy[walk ? 1 : 0], g);
      }
    }
    console.log(`[m24] worst centre gap minus combined radii over 200 runs: ${worst.toFixed(3)} m (standing ${worstBy[0].toFixed(3)}, walking ${worstBy[1].toFixed(3)}; ${worstState})`);
    // standing: HIS travel never closes the gap (≥ combined radii); walking in: since job 3.2 B2 he gives at most
    // yieldPerChain of ground, then holds it — the walking player's own separation resolves the contact (≤ 8 cm in
    // passing)
    expect(worstBy[0]).toBeGreaterThanOrEqual(-1e-6);
    expect(worstBy[1]).toBeGreaterThanOrEqual(-0.08);
  });
});

describe('M2.4: one feint rule', () => {
  it('every admitted feint queues a full chain (it follows within feintFollow, unless the player escaped range or he was interrupted)', () => {
    const w = setupReal(at(0, 0, -3));
    w.run(0.05);
    engage(w);
    pastEngageBeat(w); // (SHOGUN-PRESENCE B: after the engage beat)
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    const stroll = (t: number) => ({ ...emptyInput(), move: { x: Math.sin(t * 0.7) * 0.6, y: Math.cos(t * 0.45) * 0.5 }, cameraYaw: 0 });
    const m = w.master as unknown as Priv;
    const feints: number[] = [];
    const chains: number[] = [];
    const far: number[] = [];
    let wasFeint = false;
    let prev = '';
    w.run(60, stroll, () => {
      const f = !!w.master.view().feint;
      if (f && !wasFeint) feints.push(w.sim.time);
      wasFeint = f;
      if (m.state === 'chainWindup' && prev !== 'chainWindup') chains.push(w.sim.time);
      if (distXZ(w.master.pos, w.player.pos) > MASTER_AI.chainRange + 0.6) far.push(w.sim.time);
      prev = m.state;
    });
    let unfollowed = 0;
    for (const t of feints) {
      const followed = chains.some((c) => c > t && c <= t + MASTER_AI.feintFollow[1] + 0.05);
      const escaped = far.some((x) => x > t && x <= t + MASTER_AI.feintFollow[1] + 0.05);
      if (!followed && !escaped) unfollowed++;
    }
    console.log(`[m24] feints ${feints.length}, unfollowed without escape ${unfollowed}`);
    expect(feints.length).toBeGreaterThan(0);
    expect(unfollowed).toBe(0);
  });
  it('no feint starts while a heavy-attack stand-in in his face is being watched for a whiff', () => {
    const w = setup(at(0, 0, 6 - 2.95), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.6);
    const m = w.master as unknown as Priv & { feintNext: number };
    for (let i = 0; i < steps(3) && m.state !== 'idle'; i++) w.step();
    m.feintNext = 0; // a feint would be allowed by its own timer
    const view = w.player.view.bind(w.player);
    (w.player as unknown as { view: () => CharacterView }).view = () => ({ ...view(), anim: 'heavyAttack' }) as CharacterView;
    let feinted = false;
    for (let i = 0; i < steps(0.5); i++) {
      w.step();
      if (w.master.view().feint) feinted = true;
    }
    expect(feinted).toBe(false);
  });
});
