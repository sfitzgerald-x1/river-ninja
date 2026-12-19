// M1 (the Mechanics Lead's ruling on Berserk at double rate): while the player is Berserk within giveGround (7 m) the
// master breaks off at FULL run speed (straight away, else the nearest fan direction that increases his distance on valid
// footing inside his court; none → cornered, he circles), keeps his distance, answers from range from phase 2, and steps
// back in when it ends. A melee wind-up he had started is abandoned; an attack in its active frames and his fire cast go on.
import { describe, expect, it } from 'vitest';
import type { AbilityId, InputState } from '../../../core/contract';
import { distXZ } from '../../../core/math';
import { aimedAt } from '../../ronin/bots';
import { fireField } from '../../shared/fire';
import { ABILITY, SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight } from './bots';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, setupReal, templeHall } from './testkit';

type W = ReturnType<typeof setupReal>;
type Priv = { cooldown: number; debugStartAttack(k: string, c: unknown): boolean; debugSetPhase(c: unknown, n: number): void };
const speed = (w: W) => Math.hypot(w.master.vel.x, w.master.vel.z);
const isBerserk = (w: W) => (w.player.view() as { berserk?: boolean }).berserk === true;

/** The real player with Berserk granted, `d` m in front of an engaged master. */
function rig(d: number): W {
  const w = setupReal(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('berserk');
  w.run(0.05);
  engage(w);
  return w;
}
/** Light Berserk (ability 1) standing where it is; returns once the view says Berserk. */
function lightBerserk(w: W): void {
  for (let i = 0; i < 30 && !isBerserk(w); i++) w.step(aimedAt(w.player, w.master, [], ['ability1']) as InputState); // (a hurt player presses it once the hit-stun lets him)
  expect(isBerserk(w)).toBe(true);
}

describe('M1: the master breaks off from a Berserk player', () => {
  it(`Berserk lit within ${MASTER_AI.giveGround} m: he gives ground at full run speed; lit beyond it: he does not flee`, () => {
    const near = rig(5);
    (near.master as unknown as Priv).cooldown = 99;
    near.run(0.3);
    lightBerserk(near);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      near.step(aimedAt(near.player, near.master, []));
      peak = Math.max(peak, speed(near));
    }
    console.log(`[berserk] lit at 5 m: his peak speed in 0.5 s ${peak.toFixed(2)} m/s (run ${M.runSpeed})`);
    expect(peak).toBeGreaterThanOrEqual(0.95 * M.runSpeed);
    const far = rig(9.5);
    (far.master as unknown as Priv).cooldown = 99;
    far.run(0.3);
    lightBerserk(far);
    const d0 = distXZ(far.player.pos, far.master.pos);
    for (let i = 0; i < 30; i++) far.step(aimedAt(far.player, far.master, []));
    const d1 = distXZ(far.player.pos, far.master.pos);
    console.log(`[berserk] lit at ${d0.toFixed(2)} m: 0.5 s later ${d1.toFixed(2)} m`);
    expect(d1 - d0).toBeLessThan(0.5 * M.runSpeed * 0.5); // no full-speed flight from beyond giveGround
  });

  it('when the Berserk ENDS he steps back in: an attack of his starts within 3 s', () => {
    const w = rig(5);
    lightBerserk(w);
    for (let i = 0; i < 60 * (ABILITY.berserk.duration + 1) && isBerserk(w); i++) w.step(aimedAt(w.player, w.master, []));
    expect(isBerserk(w)).toBe(false);
    const t0 = w.sim.time;
    let started = -1;
    for (let i = 0; i < 180 && started < 0; i++) {
      w.step(aimedAt(w.player, w.master, ['forward']));
      if (/Windup$|^levitate$|^stepVanish$/.test(w.master.debug().state)) started = w.sim.time - t0;
    }
    console.log(`[berserk] after it ends: his first attack starts at +${started.toFixed(2)} s`);
    expect(started).toBeGreaterThanOrEqual(0);
  });

  it('a melee wind-up he had started is abandoned when Berserk lights within reach; a chain already cutting and his fire cast go on', () => {
    const a = rig(2.6);
    const ma = a.master as unknown as Priv;
    expect(ma.debugStartAttack('chain', a.ctx())).toBe(true);
    expect(a.master.debug().state).toBe('chainWindup');
    lightBerserk(a);
    a.step(aimedAt(a.player, a.master, []));
    expect(a.master.debug().state).not.toBe('chainWindup');
    expect(a.master.debug().state).not.toBe('chain');
    const b = rig(2.6);
    const mb = b.master as unknown as Priv;
    expect(mb.debugStartAttack('chain', b.ctx())).toBe(true);
    for (let i = 0; i < 90 && b.master.debug().state !== 'chain'; i++) b.step(aimedAt(b.player, b.master, []));
    expect(b.master.debug().state).toBe('chain');
    lightBerserk(b);
    expect(b.master.debug().state).toBe('chain'); // in its active cuts: it runs out
    const c = rig(5);
    const mc = c.master as unknown as Priv;
    mc.debugSetPhase(c.ctx(), 2);
    for (let i = 0; i < 60 && c.master.debug().state !== 'idle'; i++) c.step(aimedAt(c.player, c.master, []));
    expect(mc.debugStartAttack('fire', c.ctx())).toBe(true);
    const castState = c.master.debug().state;
    lightBerserk(c);
    console.log(`[berserk] his cast (${castState}) after Berserk lights: ${c.master.debug().state}`);
    expect(['levitate', 'cast', 'descend']).toContain(c.master.debug().state);
  });

  it('BERSERK RUSH fights: inside 7 m and not cornered he never stands (< 0.5 m/s) for more than 0.5 s; never in fire, never out of his court', () => {
    let longest = 0;
    let fireFrames = 0;
    let outFrames = 0;
    let berserkFrames = 0;
    let corneredFrames = 0;
    for (const seed of [0, 1, 2, 3, 4]) {
      let run = 0;
      masterFight('berserkRush', seed, {
        abilities: { berserk: true, fire: false, phase: false },
        onStep: (m, p) => {
          if ((p.view() as { berserk?: boolean }).berserk !== true || m.debug().state !== 'idle') {
            run = 0;
            return;
          }
          berserkFrames++;
          const dbg = m.debug() as { cornered?: boolean };
          if (dbg.cornered) corneredFrames++;
          const near = distXZ(m.pos, p.pos) < MASTER_AI.giveGround;
          if (near && !dbg.cornered && Math.hypot(m.vel.x, m.vel.z) < 0.5) run += 1 / 60;
          else run = 0;
          longest = Math.max(longest, run);
          const ctx = (m as unknown as { lastCtx: Parameters<typeof m.update>[0] | null }).lastCtx;
          if (ctx && fireField(ctx.physics).burns(ctx, m.pos, 'enemy')) fireFrames++;
          if (!m.inArena(m.pos)) outFrames++;
        },
      });
    }
    console.log(`[berserk] Berserk frames ${berserkFrames} (cornered ${corneredFrames}): longest stand inside 7 m ${longest.toFixed(2)} s, in fire ${fireFrames}, out of the court ${outFrames}`);
    expect(longest).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(fireFrames).toBe(0);
    expect(outFrames).toBe(0);
  }, 300_000);

  it('with the player never Berserk, three seeded fights match main per tick (decent with Fire and Phase, 60 s)', () => {
    // main's hashes (origin/main eba6b86, the same probe)
    const MAIN = ['0:T60.00#b65dbf7b', '1:T60.00#38efd512', '2:T60.00#3b081dce'];
    const got: string[] = [];
    for (const seed of [0, 1, 2]) {
      let h = 2166136261;
      const mix = (x: number) => {
        h ^= Math.round(x * 1000) & 0xffffffff;
        h = Math.imul(h, 16777619) >>> 0;
      };
      const f = masterFight('decent', seed, { maxTime: 60, abilities: { berserk: false, fire: true, phase: true }, onStep: (m, p) => (mix(m.pos.x), mix(m.pos.z), mix(m.pos.y), mix(p.pos.x), mix(p.pos.z), mix(p.pos.y)) });
      got.push(`${seed}:${f.won ? 'W' : f.died ? 'L' : 'T'}${f.t.toFixed(2)}#${h.toString(16)}`);
    }
    expect(got).toEqual(MAIN);
  }, 300_000);
});
