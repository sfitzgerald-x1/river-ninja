// STAGE 2, CRACKED — the bench's V14 (the Mechanics Lead's pick) and P3, the Ronin's vanish with phantom echoes:
//  - hits outside an opening deal MASTER_AI.stage2.outsideOpening × (full damage in a recovery, a stagger / stun, an
//    exposed window, the kneel); his counter stays live; he holds his ground against a Berserk player (no M1 retreat);
//  - the step's window is EARNED (none after a step cut that landed); his tempo commits the chain from DASH_CHAIN_MAX
//    with a MASTER_AI.stage2.gapFloor s floor — the median gap between his attack starts ≤ 3.0 s (six seeds; V14's 2.7 s
//    before the spaced string);
//  - his shadow step every MASTER_AI.stage2.stepEveryNth combos, every one a vanish with two phantom ECHOES: each a full
//    0.5 s slash tell, half his cut, the landings spaced (echo, echo, him last); an echo dissolves on any hit (never a
//    kill), when his strike goes active, at 3 s; never with his fire out, never at a Berserk player; ≥ 1 m from a ward;
//  - a broken cast pays HIS own stun (M.fire.breakStun) in both stages.
import { describe, expect, it } from 'vitest';
import type { AbilityId, Actor, Fort, HitInfo, InputState } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3, distXZ } from '../../../core/math';
import { emptyInput, scriptedInput } from '../../../core/input';
import { aimedAt } from '../../ronin/bots';
import { deliverHit, makeHit } from '../../shared/damage';
import { PLAYER, SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight } from './bots';
import { ECHO } from './echo';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, setupReal, templeHall, type World, pastPostRoar } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = {
  debugSetPhase(c: unknown, p: number): void;
  debugStartAttack(k: string, c: unknown): boolean;
  debug(): { state: string };
  state: string;
  cooldown: number;
  fireCd: number;
  exposedT: number;
  breaking: boolean;
  firePatches: number[];
  health: { hp: number; max: number };
};
const priv = (w: { master: unknown }) => w.master as unknown as Priv;
const echoes = (w: World) => w.sim.actors.filter((a) => (a.view() as { summonedBy?: number }).summonedBy === MASTER_ID);
function until(w: World, pred: () => boolean, s: number): number {
  const t0 = w.sim.time;
  for (let i = 0; i < steps(s); i++) {
    if (pred()) return w.sim.time - t0;
    w.step();
  }
  return pred() ? w.sim.time - t0 : Infinity;
}
/** Stage 2 against a stub player who never dies, `d` m in front of him; returns once he is idle after the break beat. */
function cracked(d = 4, opts: { invulnerable?: boolean; level?: ReturnType<typeof templeHall> } = {}) {
  const w = setup(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)), opts.level ?? templeHall());
  if (opts.invulnerable !== false) (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: true, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  priv(w).debugSetPhase(w.ctx(), 3);
  until(w, () => priv(w).state === 'idle' && !priv(w).breaking, 6);
  w.run(MASTER_AI.stages.firstAttack + 0.05); // (the post-roar second: nothing of his starts in it — finalfix.test)
  return w;
}
const lightHit = (w: World, damage = 10) => deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe' as HitInfo['kind'], damage, poiseDamage: 0, heavy: false, knockback: 0 }));

describe('stage 2 (V14): the cracked Shogun', () => {
  it(`hits OUTSIDE an opening deal ${MASTER_AI.stage2.outsideOpening} ×; in a recovery, full`, () => {
    const w = cracked();
    priv(w).cooldown = 99;
    const hp0 = w.master.hp();
    lightHit(w);
    const out = hp0 - w.master.hp();
    priv(w).state = 'recover';
    const hp1 = w.master.hp();
    lightHit(w);
    const inside = hp1 - w.master.hp();
    console.log(`[shogun2] a 10-damage light hit: idle ${out.toFixed(2)}, in a recovery ${inside.toFixed(2)}`);
    expect(out).toBeCloseTo(inside * MASTER_AI.stage2.outsideOpening, 6);
  });

  it('two light hits still draw his COUNTER in stage 2', () => {
    const w = cracked(2.4);
    priv(w).cooldown = 5;
    lightHit(w, 1);
    w.step();
    lightHit(w, 1);
    expect(until(w, () => priv(w).state === 'counterStep' || priv(w).state === 'counterWindup', 0.5)).toBeLessThan(0.5);
  });

  it('he HOLDS HIS GROUND against a Berserk player in stage 2 (no M1 retreat): Berserk lit at 4 m, he does not back off', () => {
    const w = setupReal(at(0, 0, 2), masterSpawn(at(0, 0, 6)), templeHall());
    (w.player as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('berserk');
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 3);
    until(w, () => priv(w).state === 'idle' && !priv(w).breaking, 6);
    pastPostRoar(w);
    w.player.pos.x = 0;
    w.player.pos.z = w.master.pos.z - 4;
    for (let i = 0; i < 30 && (w.player.view() as { berserk?: boolean }).berserk !== true; i++) w.step(aimedAt(w.player, w.master, [], ['ability1']) as InputState);
    expect((w.player.view() as { berserk?: boolean }).berserk).toBe(true);
    const d0 = distXZ(w.player.pos, w.master.pos);
    let maxD = d0;
    for (let i = 0; i < steps(1.5); i++) {
      w.step(aimedAt(w.player, w.master, []) as InputState);
      maxD = Math.max(maxD, distXZ(w.player.pos, w.master.pos));
    }
    console.log(`[shogun2] Berserk at ${d0.toFixed(2)} m: the farthest he got in 1.5 s ${maxD.toFixed(2)} m`);
    expect(maxD).toBeLessThan(MASTER_AI.giveGround);
  });

  it(`a broken cast pays HIS own stun (${M.fire.breakStun} s), in stage 2 as in stage 1`, () => {
    for (const stage of [1, 2] as const) {
      const w = stage === 2 ? cracked(6) : (() => {
        const v = setup(at(0, 0, 0), masterSpawn(at(0, 0, 6)), templeHall());
        (v.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: true, damage: 0, killed: false });
        v.run(0.05);
        engage(v);
        pastEngageBeat(v);
        priv(v).debugSetPhase(v.ctx(), 2);
        until(v, () => priv(v).state === 'idle', 4);
        return v;
      })();
      priv(w).fireCd = 0;
      priv(w).firePatches = [];
      expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
      w.run(0.4);
      for (let i = 0; i < M.fire.breakShurikens; i++) deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'shuriken' as HitInfo['kind'], damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
      until(w, () => priv(w).state === 'stun', 2);
      const stun = until(w, () => priv(w).state !== 'stun', 3);
      console.log(`[shogun2] stage ${stage}: broken cast → stun ${stun.toFixed(2)} s, then ${priv(w).state}`);
      expect(stun).toBeGreaterThanOrEqual(M.fire.breakStun - 2 * FIXED_DT);
      expect(stun).toBeLessThanOrEqual(M.fire.breakStun + 2 * FIXED_DT);
    }
  });

  it('the TEMPO: against a player who is not Berserk his attack starts in stage 2 are ≤ 3.0 s apart (median, decent bot, six seeds)', () => {
    const STARTS = new Set(['chainWindup', 'rushWindup', 'counterStep', 'levitate', 'stepVanish', 'antiAirWindup']);
    const gaps: number[] = [];
    for (let seed = 0; seed < 6; seed++) {
      let prev = '';
      let last = -1;
      masterFight('decent', 9000 + seed, {
        abilities: { berserk: true, fire: true, phase: true },
        onStep: (mm, pp, t) => {
          const m = mm as unknown as { stageNow(): number; breaking: boolean; debug(): { state: string } };
          const st = m.debug().state;
          const bz = (pp.view() as { berserk?: boolean }).berserk === true;
          if (m.stageNow() === 2 && !m.breaking && STARTS.has(st) && st !== prev) {
            if (last >= 0 && !bz) gaps.push(t - last);
            last = bz ? -1 : t;
          }
          prev = st;
        },
      });
    }
    const s = [...gaps].sort((a, b) => a - b);
    const med = s[Math.floor(s.length / 2)];
    console.log(`[shogun2] stage-2 gaps between his attack starts (not Berserk): ${s.length} gaps, median ${med.toFixed(2)} s`);
    expect(s.length).toBeGreaterThan(10);
    // (V14's 2.7 s; the spaced string — his cut 0.7 s after the last echo, a step every combo below half — adds 0.4 s
    // to each vanish: measured 2.82 s with the old bench bots, 2.95 s with the echo-aware ones)
    expect(med).toBeLessThanOrEqual(3.0);
  }, 600_000);
});

describe('P3: the vanish with phantom echoes', () => {
  /** A forced shadow step in stage 2; the swipes and telegraphs that follow, in order. */
  function vanish(w: World) {
    priv(w).cooldown = 0;
    const t0 = w.sim.time;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    let most = 0;
    let views: { summonedBy?: number; ninjaClass?: string; height: number }[] = [];
    for (let i = 0; i < steps(2.5); i++) {
      w.step();
      const e = echoes(w);
      if (e.length > most) {
        most = e.length;
        views = e.map((a) => a.view() as never);
      }
    }
    const swipes = w.events('swipe').filter((e) => e.time >= t0).map((e) => ({ t: e.time - t0, owner: e.p.ownerId as number }));
    const tells = w.events('enemyTelegraph').filter((e) => e.time >= t0 && e.p.enemyId !== MASTER_ID).map((e) => ({ t: e.time - t0, id: e.p.enemyId as number, d: e.p.duration as number }));
    return { most, views, swipes, tells };
  }

  it('every stage-2 shadow step: two echoes (phantom size, summonedBy him), each a FULL 0.5 s slash tell, landings spaced ≥ 0.25 s, his own cut last; none left after', () => {
    const w = cracked(4);
    const r = vanish(w);
    console.log(`[shogun2] vanish: echoes ${r.most}, tells ${r.tells.map((x) => `${x.t.toFixed(2)}(${x.d})`).join(' ')}, swipes ${r.swipes.map((x) => `${x.owner === MASTER_ID ? 'HIM' : 'echo'}@${x.t.toFixed(2)}`).join(' ')}`);
    expect(r.most).toBe(2);
    for (const v of r.views) {
      expect(v.summonedBy).toBe(MASTER_ID);
      expect(v.ninjaClass).toBe('phantom');
      expect(v.height).toBeCloseTo(ECHO.height, 6);
    }
    expect(r.tells.length).toBe(2);
    for (const t of r.tells) {
      expect(t.d).toBe(ECHO.tell);
      const cut = r.swipes.find((s) => s.owner === t.id)!;
      expect(cut.t - t.t).toBeGreaterThanOrEqual(ECHO.tell - FIXED_DT - 1e-9);
    }
    const order = r.swipes.slice(0, 3);
    expect(order.map((s) => (s.owner === MASTER_ID ? 'him' : 'echo'))).toEqual(['echo', 'echo', 'him']);
    for (let k = 1; k < 3; k++) expect(order[k].t - order[k - 1].t).toBeGreaterThanOrEqual(0.25 - 1e-9);
    expect(echoes(w).length).toBe(0);
  });

  it('ONE hit dissolves an echo — never a kill, then untargetable; it never cuts', () => {
    const w = cracked(4);
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    let e: Actor | undefined;
    for (let i = 0; i < steps(1) && !e; i++) {
      w.step();
      e = echoes(w).find((a) => (a.view().presence ?? 1) >= 0.5);
    }
    expect(e).toBeDefined();
    const r1 = e!.receiveHit(makeHit(w.player, e!, { kind: 'swipe' as HitInfo['kind'], damage: 10, poiseDamage: 0, heavy: false, knockback: 0 }), w.ctx());
    expect(r1.applied).toBe(true);
    expect(r1.killed).toBe(false);
    const r2 = e!.receiveHit(makeHit(w.player, e!, { kind: 'swipe' as HitInfo['kind'], damage: 10, poiseDamage: 0, heavy: false, knockback: 0 }), w.ctx());
    expect(r2.applied).toBe(false);
    expect(e!.view().invulnerable).toBe(true);
    const t0 = w.sim.time;
    w.run(2);
    expect(w.events('swipe').filter((x) => x.time >= t0 && x.p.ownerId === e!.id).length).toBe(0);
    expect(w.sim.actors.includes(e!)).toBe(false);
  });

  it('no echoes while his fire is out, nor at a Berserk player (a plain step then); a reset removes them at once', () => {
    const w = cracked(4);
    (w.master as unknown as { ignite(c: unknown, p: unknown, r: number): void }).ignite(w.ctx(), at(6, 0, -6), 1); // (a LIVE patch, away from his line)
    expect(priv(w).firePatches.length).toBe(1);
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    w.run(1);
    expect(echoes(w).length).toBe(0);
    priv(w).firePatches = [];
    until(w, () => priv(w).state === 'idle', 4);
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    w.run(0.4);
    expect(echoes(w).length).toBe(2);
    (w.master as unknown as { disengage(c: unknown): void }).disengage(w.ctx());
    w.step();
    expect(echoes(w).length).toBe(0);
  });

  it('echo spots keep ≥ 1 m from a boss ward — on a vanish that DOES spawn them (a ward wall on one side refuses its spots; the others are taken)', () => {
    const lvl = templeHall();
    const fort = lvl.forts[0] as Fort;
    const wards = [box3(-2.0, 0, -10, -1.6, 14, 10)]; // (a ward wall 1.6 m to the player's −x side)
    lvl.forts[0] = { ...fort, wards };
    const w = cracked(4, { level: lvl });
    w.run(MASTER_AI.stages.firstAttack + 0.1);
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    let minD = Infinity;
    let most = 0;
    for (let i = 0; i < steps(1); i++) {
      w.step();
      most = Math.max(most, echoes(w).length);
      for (const e of echoes(w)) for (const b of wards) minD = Math.min(minD, Math.hypot(Math.max(b.min.x - e.pos.x, 0, e.pos.x - b.max.x), Math.max(b.min.z - e.pos.z, 0, e.pos.z - b.max.z)));
    }
    console.log(`[shogun2] echoes spawned ${most}; nearest a ward: ${minD.toFixed(2)} m`);
    expect(most).toBe(2);
    expect(minD).toBeGreaterThanOrEqual(1 - 1e-6);
  });
});

describe('stage 2: the step\'s window is earned by a DELIBERATE DODGE or a MISS only (the Lead\'s rule B, with the real Player)', () => {
  type Out = { playerOutcome: { t: number; kind: string } | null; exposed(): boolean; echoesOn: boolean };
  const out = (w: { master: unknown }) => w.master as unknown as Out & Priv;
  /** The real player at `d` m, stage 2 after the break beat. */
  function real(d = 4) {
    const w = setupReal(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 3);
    for (let i = 0; i < steps(6) && !(priv(w).state === 'idle' && !priv(w).breaking); i++) w.step(emptyInput());
    pastPostRoar(w);
    return w;
  }
  /** A forced shadow step; `act` gives the player's input each tick (with the master's state). Returns at his strike. */
  function step(w: ReturnType<typeof real>, act: (state: string, t: number) => InputState) {
    priv(w).cooldown = 0;
    expect(priv(w).debugStartAttack('step', w.ctx())).toBe(true);
    let tellT = -1;
    for (let i = 0; i < steps(3); i++) {
      const st = priv(w).state;
      if (st === 'stepTell' && tellT < 0) tellT = w.sim.time;
      w.step(act(st, tellT < 0 ? -1 : w.sim.time - tellT));
      if (tellT >= 0 && priv(w).state !== 'stepTell') return;
    }
    throw new Error('no strike');
  }

  it('an ECHO\'s hit before his cut, no roll: the string runs PAST the mercy (≥ PLAYER.hurtInvuln) and his cut LANDS — and no window', () => {
    const w = real(4);
    const hp0 = w.player.hp();
    const t0 = w.sim.time;
    step(w, () => emptyInput());
    const o = out(w);
    const hits = w.events('playerDamaged').filter((e) => e.time >= t0).map((e) => e.time);
    const cutAt = w.sim.time - FIXED_DT;
    console.log(`[shogun2] echo hit then his cut: player ${hp0} → ${w.player.hp()} pips, hits at +${hits.map((h) => (h - t0).toFixed(2)).join(', +')} s, his cut ${o.playerOutcome?.kind}, ${(cutAt - hits[0]).toFixed(2)} s after the first hit (mercy ${PLAYER.hurtInvuln} s), exposed ${o.exposed()}`);
    expect(hits.length).toBeGreaterThanOrEqual(2); // (an echo landed, then his cut)
    expect(cutAt - hits[0]).toBeGreaterThan(PLAYER.hurtInvuln); // (the fixture runs past the mercy)
    expect(o.playerOutcome?.kind).toBe('landed');
    expect(o.exposed()).toBe(false);
  });

  it('a ROLL through his cut: the window opens', () => {
    const w = real(4);
    out(w).echoesOn = false; // (his cut alone)
    let rolled = false;
    step(w, (st, t) => {
      if (st === 'stepTell' && !rolled && t >= M.step.tell - 0.12) {
        rolled = true;
        return scriptedInput(['left'], ['dodge']);
      }
      return emptyInput();
    });
    const o = out(w);
    console.log(`[shogun2] a roll through his cut: outcome ${o.playerOutcome?.kind}, exposed ${o.exposed()}`);
    expect(o.playerOutcome?.kind).toBe('dodged');
    expect(o.exposed()).toBe(true);
  });

  it('a MISS (his cut reaches nobody): the window opens; a cut that LANDS: none', () => {
    const w = real(4);
    out(w).echoesOn = false;
    step(w, (st) => {
      if (st === 'stepTell') Object.assign(w.player.pos, { x: 12, y: 0, z: -8 }); // (out of reach as it lands)
      return emptyInput();
    });
    expect(out(w).exposed()).toBe(true);
    for (let i = 0; i < steps(4) && priv(w).state !== 'idle'; i++) w.step(emptyInput());
    Object.assign(w.player.pos, { x: 0, y: 0, z: 2 });
    const hp0 = w.player.hp();
    step(w, () => emptyInput());
    console.log(`[shogun2] a cut that lands: ${hp0} → ${w.player.hp()} pips, exposed ${out(w).exposed()}`);
    expect(w.player.hp()).toBeLessThan(hp0);
    expect(out(w).exposed()).toBe(false);
  });
});
