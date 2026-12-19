// Master M2: the motion pass (accelerations, a planted pause, capped turns, a leading look, footwork with feints) and the
// Sol review of 1592658 (bolts cancelled on defeat / reset, an edge-checked fire path, one current-time damage gate, a
// full encounter reset, bodyless EVADED, a safe roar push, Berserk gating the counter and the rush → chain, the hall's
// beams 2 m wide, the unreachable rule in every phase).
import { describe, expect, it } from 'vitest';
import type { HitInfo, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3, distXZ } from '../../../core/math';
import { emptyInput, scriptedInput } from '../../../core/input';
import { deliverHit, makeHit } from '../../shared/damage';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { fireLeavesPath } from '../../shared/firepath';
import { MASTER_AI, type ShogunMaster } from './master';
import { motionStats } from './motion';
import { at, engage, pastEngageBeat, MASTER_ID, masterSpawn, setup, setupReal, solid, templeHall, zone, type World, pastPostRoar } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
const until = (w: World, pred: () => boolean, max = 6) => {
  for (let i = 0; i < steps(max) && !pred(); i++) w.step();
  return pred();
};
const hit = (w: World, spec: { kind?: string; damage: number; poise?: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: (spec.kind ?? 'swipe') as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 0 }));
function engaged(playerAt = at(0, 0, -2), level?: Level) {
  const w = setup(playerAt, masterSpawn(), level ?? templeHall());
  w.run(0.05);
  engage(w);
  return w;
}
const bolts = (w: World) => w.sim.projectiles.filter((p) => p.alive() && p.view().kind === 'fireBolt' && p.view().owner === 'enemy');

describe('M2 motion', () => {
  it('accelerates on a curve (no instant start): ≥ 0.15 s from rest to 90 % of run speed; stops on a curve too', () => {
    const w = engaged(at(0, 0, -9));
    const m = w.master;
    let t90 = -1;
    let maxJump = 0;
    let last = 0;
    let lastIdle = false;
    const t0 = w.sim.time;
    w.run(1.5, undefined, () => {
      const sp = Math.hypot(m.vel.x, m.vel.z);
      const idle = m.debug().state === 'idle';
      if (idle && lastIdle) maxJump = Math.max(maxJump, sp - last); // consecutive free frames only
      last = sp;
      lastIdle = idle;
      if (t90 < 0 && sp >= 0.9 * M.runSpeed) t90 = w.sim.time - t0;
    });
    console.log(`[m2] to 90 % run speed in ${t90.toFixed(2)} s; largest one-frame speed jump while free ${maxJump.toFixed(2)} m/s`);
    expect(t90).toBeGreaterThanOrEqual(0.15);
    expect(maxJump).toBeLessThan(M.runSpeed * 0.3);
  });
  it(`a PLANTED pause (feet still) of ${MASTER_AI.plant[0]}–${MASTER_AI.plant[1]} s before the chain's tell ends; the tell itself is unchanged`, () => {
    const w = engaged(at(0, 0, 3.0));
    const m = w.master;
    expect(m.debugStartAttack('chain', w.ctx())).toBe(true);
    let stillBeforeCut = 0;
    let tellFrames = 0;
    while (m.debug().state === 'chainWindup') {
      w.step();
      if (m.debug().state !== 'chainWindup') break;
      tellFrames++;
      stillBeforeCut = Math.hypot(m.vel.x, m.vel.z) === 0 ? stillBeforeCut + 1 : 0;
    }
    expect(stillBeforeCut * FIXED_DT).toBeGreaterThanOrEqual(MASTER_AI.plant[0] - 2 * FIXED_DT);
    expect(Math.abs((tellFrames + 1) * FIXED_DT - M.chain.telegraph)).toBeLessThanOrEqual(FIXED_DT + 1e-9);
  });
  it(`turns are capped (≤ ${MASTER_AI.turnRate} rad/s free, ≤ ${MASTER_AI.windupTurnRate} rad/s in a tell); his look leads his feet`, () => {
    const w = engaged(at(0, 0, 4.5));
    const m = w.master;
    let worstFree = 0;
    let worstTell = 0;
    let leads = 0;
    let last = m.yaw;
    w.run(10, undefined, () => {
      let d = m.yaw - last;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const rate = Math.abs(d) / FIXED_DT;
      const st = m.debug().state;
      if (st === 'idle') worstFree = Math.max(worstFree, rate);
      if (st.endsWith('Windup')) worstTell = Math.max(worstTell, rate);
      if (m.view().lookYaw !== undefined) leads++;
      last = m.yaw;
    });
    expect(worstFree).toBeLessThanOrEqual(MASTER_AI.turnRate + 1e-6);
    expect(worstTell).toBeLessThanOrEqual(MASTER_AI.windupTurnRate + 1e-6);
    expect(leads).toBeGreaterThan(0);
  });
  it('feints: a half-step with NO telegraph (no enemyTelegraph, no telegraph / telegraphCommitted fields), ≤ 1 per 4 s', () => {
    const w = setupReal(at(0, 0, -3));
    w.run(0.05);
    engage(w);
    const m = w.master;
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
    const feints: number[] = [];
    let inFeint = false;
    let leaked = 0;
    // the player strolls a slow figure (as in the motion strip): he circles, so feints happen
    const stroll = (t: number) => ({ ...emptyInput(), move: { x: Math.sin(t * 0.7) * 0.6, y: Math.cos(t * 0.45) * 0.5 }, cameraYaw: 0 });
    // (SHOGUN-PRESENCE: at 1.25× the bodies meet 0.11 m sooner, he circles less on this stroll — 123 idle frames in the feint
    // band per 40 s against 335 at 1.0× — so the fixture runs 80 s to still exercise feints; the rule is unchanged)
    w.run(80, stroll, () => {
      const v = m.view() as { feint?: boolean; telegraph?: string; telegraphCommitted?: boolean };
      if (v.feint) {
        if (!inFeint) feints.push(w.sim.time);
        if (v.telegraph !== undefined || v.telegraphCommitted !== undefined) leaked++;
        if (w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).some((e) => Math.abs(e.time - w.sim.time) < FIXED_DT / 2)) leaked++;
      }
      inFeint = !!v.feint;
    });
    console.log(`[m2] feints in 80 s: ${feints.length} at ${feints.map((t) => t.toFixed(1)).join(', ')}; leaked cues ${leaked}`);
    expect(feints.length).toBeGreaterThan(0); // the fixture must actually exercise feints
    expect(leaked).toBe(0);
    for (let i = 1; i < feints.length; i++) expect(feints[i] - feints[i - 1]).toBeGreaterThanOrEqual(MASTER_AI.feintEvery - 1e-6);
  });
  it('S-b: two light hits at the start of a feint → the counter ENDS the feint (no frame with feint and a tell together)', () => {
    const w = engaged(at(0, 0, 3.2));
    pastEngageBeat(w); // (SHOGUN-PRESENCE B: after the engage beat)
    const m = w.master as unknown as { feintStart: number; feintUntil: number; feintNext: number; cooldown: number };
    m.cooldown = 1; // (between attacks: the old fixture ran inside the engage cooldown, which the beat replaces)
    w.step();
    m.feintStart = w.sim.time;
    m.feintUntil = w.sim.time + MASTER_AI.feintTime;
    m.feintNext = w.sim.time + 10;
    w.step();
    expect(w.master.view().feint).toBe(true);
    hit(w, { damage: 1 });
    hit(w, { damage: 1 });
    let overlap = 0;
    let counter = false;
    for (let i = 0; i < steps(1); i++) {
      w.step();
      const v = w.master.view();
      if (v.feint && (v.telegraph !== undefined || v.telegraphCommitted !== undefined)) overlap++;
      if (v.telegraph !== undefined) counter = true;
    }
    expect(counter).toBe(true);
    expect(overlap).toBe(0);
  });
  it('the shadow step stays avoidable: the real player rolls its cut over ≥ 8 contiguous frames (pressed from its tell)', () => {
    const ok: number[] = [];
    for (let k = 0; k <= 26; k++) {
      const w = setupReal(at(0, 0, -2));
      w.run(0.05);
      engage(w);
      const m = w.master;
      m.debugSetPhase(w.ctx(), 3);
      until(w, () => m.debug().state === 'idle', 4);
      pastPostRoar(w);
      if (!m.debugStartAttack('step', w.ctx())) continue;
      let cutAt = -1;
      let i = 0;
      w.run(2, () => {
        const f = i++;
        if (cutAt < 0 && w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.kind === 'leap').length) cutAt = f + steps(M.step.tell);
        return cutAt >= 0 && f === cutAt - k ? scriptedInput(['left'], ['dodge']) : emptyInput();
      });
      if (w.events('hit', (p) => p.attackerId === MASTER_ID && (p.damage as number) > 0).length === 0) ok.push(k);
    }
    let best = 0;
    for (const k of ok) {
      if (ok.includes(k - 1)) continue;
      let n = 0;
      while (ok.includes(k + n)) n++;
      best = Math.max(best, n);
    }
    console.log(`[m2] shadow step: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
    expect(best).toBeGreaterThanOrEqual(8);
  });

  it('NOT ROBOTIC (vs the decent bot, seeds 0–5, 60 s each): the MEDIAN over six seeds of direction changes per 60 s of fight time, frames at exactly 0 / max speed, speed variety and path predictability', () => {
    // (the Lead's ruling, after the vault fix) the dash-in now carries much of his movement: a dash that ends in his chain
    // replaces the circling and walking-in that made most of the direction changes before (at the vault fix's defective
    // 3.3 m hand-over, completed dashes handed back and walked in again: 51–68 / 60 s; with the 4.2 m rule: 24–49). The
    // count is normalised by the fight's REAL length (a fight that ends early is not a low count) and taken as the median
    // of seeds 0–5, not one seed. Before M2 (seed 0): yawRateStd 2.02, speedStd 3.16, fracZero 0.31, fracMax 0.35,
    // dirChanges 18, pred median 1.27.
    const rows = [0, 1, 2, 3, 4, 5].map((s) => motionStats(s, 60));
    const med = (xs: number[]) => {
      const a = [...xs].sort((x, y) => x - y);
      return (a[2] + a[3]) / 2;
    };
    const r = {
      dirChangesPerMin: med(rows.map((x) => x.dirChangesPerMin)),
      zeroOrMax: med(rows.map((x) => x.fracZero + x.fracMax)),
      speedStd: med(rows.map((x) => x.speedStd)),
      predErrMedian: med(rows.map((x) => x.predErrMedian)),
    };
    console.log(`[m2] motion, seeds 0–5: dir changes / 60 s ${rows.map((x) => x.dirChangesPerMin.toFixed(1)).join(' / ')} (fights ${rows.map((x) => x.fightSeconds.toFixed(0)).join(' / ')} s) · 0/max ${rows.map((x) => (x.fracZero + x.fracMax).toFixed(3)).join(' / ')} · speedStd ${rows.map((x) => x.speedStd.toFixed(2)).join(' / ')} · pred ${rows.map((x) => x.predErrMedian.toFixed(2)).join(' / ')} → medians ${JSON.stringify(r)}`);
    expect(r.dirChangesPerMin).toBeGreaterThanOrEqual(20);
    expect(r.zeroOrMax).toBeLessThan(0.1);
    expect(r.speedStd).toBeGreaterThan(1.0);
    expect(r.predErrMedian).toBeGreaterThan(1.6);
  }, 600_000);
});

describe('Sol review of 1592658', () => {
  it('B1: a bolt in flight when he is defeated — or when the fight resets — is CUT (the real kit): no hit, no fire after it', () => {
    for (const ending of ['defeat', 'reset'] as const) {
      const w = setupReal(at(0, 0, -6));
      w.run(0.05);
      engage(w);
      const m = w.master;
      m.debugSetPhase(w.ctx(), ending === 'defeat' ? 3 : 2); // (the stages: a defeat is in stage 2, after the armour break)
      until(w, () => m.debug().state === 'idle', 6);
      pastPostRoar(w);
      (m as unknown as { casts: number }).casts = 0; // (a cast that throws bolts: stage 1's bolts, stage 2's fan)
      expect(m.debugStartAttack('fire', w.ctx())).toBe(true);
      until(w, () => bolts(w).length > 0, 2);
      expect(bolts(w).length).toBeGreaterThan(0);
      let tEnd: number;
      if (ending === 'defeat') {
        m.health.hp = 1;
        m.poise = 1e9;
        hit(w, { kind: 'shuriken', damage: 5 }); // (levitating: a shuriken kills)
        expect(w.events('bossDefeated').length).toBe(1);
        tEnd = w.sim.time;
      } else {
        deliverHit(w.ctx(), w.player, makeHit(w.master, w.player, { kind: 'hazard', damage: 99, knockback: 0 }));
        until(w, () => w.events('bossDisengaged').length > 0, 1);
        expect(w.events('bossDisengaged').length).toBe(1);
        tEnd = w.sim.time;
      }
      expect(bolts(w).length, ending).toBe(0);
      w.run(2);
      const late = w.events('hit', (p) => p.attackerId === MASTER_ID).filter((e) => e.time > tEnd);
      const fires = w.events('fireZone' as never).filter((e) => e.time > tEnd);
      expect(late.length, ending).toBe(0);
      expect(fires.length, ending).toBe(0);
    }
  });

  it('B2: a patch in a 1.8 m doorway of a thin wall is refused (the edge-checked flood); the kick lanes between pillars stay unburnt', () => {
    const level = templeHall();
    level.forts = [];
    level.solids = [solid(box3(-5, 0, -8, 5, 3, -7.8)), solid(box3(-5, 0, 7.8, 5, 3, 8)), solid(box3(-5.2, 0, -8, -5, 3, 8)), solid(box3(5, 0, -8, 5.2, 3, 8)), solid(box3(-5, 0, -0.1, 1.6, 3, 0.1)), solid(box3(3.4, 0, -0.1, 5, 3, 0.1))];
    const w = setup(at(0, 0, -5), masterSpawn(at(0, 0, 5)), level);
    w.run(0.05);
    const rect = { x0: -5, z0: -8, x1: 5, z1: 8 };
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true); // through the doorway
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect, candidate: { pos: at(2.5, 0, 0), radius: M.fire.patchRadius } })).toBe(false);
    // the hall: a patch centred in a pillar pair's lane is refused (no new patch there)
    const w2 = engaged(at(-12, 0, -6));
    const m2 = w2.master as unknown as { ignite(ctx: unknown, at: unknown): void; firePatches: number[] };
    m2.ignite(w2.ctx(), at(-12, 0, 0));
    expect(m2.firePatches.length).toBe(0);
  });

  it('S1: one current-time gate — two of his strike deliveries in one step: the second is withheld BEFORE the player\'s mercy', () => {
    const w = engaged(at(0, 0, 3.6));
    const m = w.master as unknown as { deal(ctx: unknown, a: unknown, dmg: number, kind: string, k: number): void };
    const seen: number[] = [];
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => {
      seen.push(w.sim.time);
      return real(h, c as never);
    };
    w.run(1.0);
    const n0 = seen.length;
    m.deal(w.ctx(), w.player, 1, 'enemySlash', 0);
    m.deal(w.ctx(), w.player, 1, 'enemySlash', 0);
    expect(seen.length - n0).toBe(1);
    w.run(MASTER_AI.minHitSpacing);
    m.deal(w.ctx(), w.player, 1, 'enemySlash', 0);
    expect(seen.length - n0).toBe(2);
  });

  it('S2: killed during his post-step recovery, the player respawns: no exposure, no cooldowns, no counter history survive', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 4);
    pastPostRoar(w);
    m.debugStartAttack('step', w.ctx());
    until(w, () => m.debug().state === 'recover' && m.exposed(), 2);
    (w.player as unknown as { health: { hp: number } }).health.hp = 0;
    w.step();
    expect(m.exposed()).toBe(false);
    expect(m.debug().cooldowns.step).toBe(0);
    expect(m.debug().counterHits).toBe(0);
  });

  it('S3: a bodyless Shogun lets a shuriken pass (EVADED, no deflect)', () => {
    const w = engaged(at(0, 0, -2));
    const m = w.master;
    m.debugSetPhase(w.ctx(), 3);
    until(w, () => m.debug().state === 'idle', 4);
    pastPostRoar(w);
    m.debugStartAttack('step', w.ctx());
    const n0 = w.log.length;
    const r = hit(w, { kind: 'shuriken', damage: 6 }) as { applied: boolean; evaded?: boolean };
    expect(r.applied).toBe(false);
    expect(r.evaded).toBe(true);
    expect(w.log.slice(n0).some((e) => e.type === 'deflect')).toBe(false);
  });

  it('S4: the roar\'s push stops short of a kill volume behind the player (no pip lost)', () => {
    const level = templeHall();
    level.zones.push(zone('killVolume', box3(-3, -1, 1.5, 3, 1, 3)));
    const w = setupReal(at(0, 0, 3.5).z ? at(0, 0, 4.2 - 3) : at(0, 0, 1), masterSpawn(at(0, 0, 0)), level);
    w.run(0.05);
    Object.assign(w.player.pos, { x: 0, y: 0, z: 0.0 + 1.2 });
    engage(w);
    const hp = w.player.hp();
    w.master.debugSetPhase(w.ctx(), 2);
    w.run(2);
    expect(w.player.pos.z).toBeLessThan(1.5);
    expect(w.player.hp()).toBe(hp);
  });

  it('S5: BERSERK gates the counter (two light hits start no counterStep)', () => {
    const w = engaged(at(0, 0, 4.6));
    const m = w.master;
    const v = w.player.view.bind(w.player);
    (w.player as unknown as { view: () => object }).view = () => ({ ...v(), berserk: true });
    w.run(0.2);
    hit(w, { damage: 4, poise: 1 });
    w.run(0.2);
    hit(w, { damage: 4, poise: 1 });
    expect(m.debug().state).not.toBe('counterStep');
  });

  it('S6: the hall\'s beams are 2 m wide', () => {
    const beams = templeHall().solids.filter((s) => s.tag === 'beam');
    expect(beams.length).toBe(2);
    for (const b of beams) expect(b.box.max.z - b.box.min.z).toBeCloseTo(2, 6);
  });

  it('RULING: unreachable in PHASE 1 too — a player on a narrow pillar top: projectiles cut after 1.5 s; reset after 20 s', () => {
    const level = templeHall();
    level.solids.push(solid(box3(7.4, 0, -8.6, 8.6, 4.6, -7.4), 'stone', 'perch'));
    const w = setup(at(8, 4.6, -8), masterSpawn(), level);
    w.run(0.05);
    engage(w);
    w.run(MASTER_AI.unreachableAfter + 0.5);
    let dealt = 0;
    for (let k = 0; k < 6; k++) {
      dealt += hit(w, { kind: 'shuriken', damage: 6 }).damage;
      w.run(0.5);
    }
    expect(dealt).toBe(0);
    w.run(MASTER_AI.unreachableReset);
    expect(w.events('bossDisengaged').length).toBeGreaterThanOrEqual(1);
    void (null as unknown as ShogunMaster);
    void distXZ;
  });
});

describe('M2.1 view hints', () => {
  // contract: turnDir is ACTOR-RELATIVE (-1 = toward his own left, +1 = toward his own right). He spawns at (0, 0, 6) facing
  // −Z (yaw π): his right is +X (rightFromYaw), his left −X.
  // (SHOGUN-PRESENCE B: the player stands in the middle of his stalk band, 4.2 m to his side, so he PIVOTS there; at
  // 2.6 m he backs away while turning — the complement below pins that no pivot hint is published on the move)
  for (const [side, x, want] of [['left', -4.2, -1], ['right', 4.2, 1]] as const) {
    it(`turning toward his own ${side} reports turnDir ${want}`, () => {
      const w = engaged(at(x, 0, 6));
      let first = 0;
      for (let i = 0; i < steps(1.5) && first === 0; i++) {
        w.step();
        first = w.master.view().turnDir ?? 0;
      }
      expect(first).toBe(want);
    });
  }
  it('turning while he BACKS AWAY (the player 2.6 m to his side, inside his stalk band) publishes NO pivot hint while he moves', () => {
    for (const side of [-1, 1]) {
      // after the engage beat (he pivots in place to face the player there), the player steps 2.6 m to his side
      const w = engaged(at(0, 0, 6 - 3.5));
      for (let i = 0; i < steps(MASTER_AI.engageBeat + 0.05); i++) w.step();
      const v0 = w.master.view();
      const r = { x: Math.cos(v0.yaw), z: -Math.sin(v0.yaw) }; // his right (rightFromYaw)
      w.player.pos.x = v0.pos.x + r.x * 2.6 * side;
      w.player.pos.z = v0.pos.z + r.z * 2.6 * side;
      let pivots = 0;
      let moved = 0;
      for (let i = 0; i < steps(0.6); i++) {
        w.step();
        const v = w.master.view();
        const moving = Math.hypot(v.vel.x, v.vel.z) >= 0.4;
        if (moving) moved++;
        if (moving && v.turnDir) pivots++; // (a tick or two of pivot before he picks up speed is a real pivot)
      }
      expect(moved).toBeGreaterThan(0); // he is on the move…
      expect(pivots).toBe(0); // …and while he moves the pivot-in-place hint stays silent (Characters turns him from his displacement)
    }
  });
});

describe('M2.1 pressure', () => {
  it('a player STRAFING at full run input (no roll) is cut by at least one blow in ≥ 12 of 20 chains', () => {
    let landed = 0;
    const per: string[] = [];
    for (let k = 0; k < 20; k++) {
      const dist = 2.3 + (k % 5) * 0.15;
      const side = k % 2 ? 1 : -1;
      const w = setupReal(at(0, 0, 6 - dist));
      w.run(0.05);
      engage(w);
      const m = w.master as unknown as { debugStartAttack(kind: string, c: unknown): boolean };
      expect(m.debugStartAttack('chain', w.ctx())).toBe(true);
      const t0 = w.sim.time;
      const strafe = () => {
        const p = w.player.pos;
        const b = w.master.pos;
        return { ...emptyInput(), move: { x: side, y: 0 }, cameraYaw: Math.atan2(b.x - p.x, b.z - p.z) };
      };
      w.run(M.chain.telegraph + 1.4, strafe);
      const hits = w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).filter((e) => e.time >= t0);
      if (hits.length) landed++;
      per.push(String(hits.length));
    }
    console.log(`[m2] strafing chains landing ≥ 1 cut: ${landed} / 20 (${per.join(' ')})`);
    expect(landed).toBeGreaterThanOrEqual(12);
  });
});

describe('M2.2 the first cut', () => {
  it('a player BACKING AWAY at walk speed with no roll is hit by cut 1 in ≥ 12 of 20 chains; the close-in never reaches body contact', () => {
    let landed = 0;
    let closest = Infinity;
    for (let k = 0; k < 20; k++) {
      const dist = 2.4 + (k % 5) * 0.15;
      const w = setupReal(at((k % 3) - 1, 0, 6 - dist));
      w.run(0.05);
      engage(w);
      const m = w.master as unknown as { debugStartAttack(kind: string, c: unknown): boolean; state: string };
      expect(m.debugStartAttack('chain', w.ctx())).toBe(true);
      const t0 = w.sim.time;
      const back = () => {
        const p = w.player.pos;
        const b = w.master.pos;
        return { ...emptyInput(), move: { x: 0, y: -0.5 }, cameraYaw: Math.atan2(b.x - p.x, b.z - p.z) }; // half stick: a walk
      };
      for (let i = 0; i < steps(M.chain.telegraph + 0.1); i++) {
        w.step(back());
        if (m.state === 'chainWindup') closest = Math.min(closest, distXZ(w.master.pos, w.player.pos));
      }
      const hits = w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).filter((e) => e.time >= t0);
      if (hits.length) landed++;
    }
    console.log(`[m2] backing player: cut 1 landed in ${landed} / 20 chains; closest during the tell ${closest.toFixed(2)} m`);
    expect(landed).toBeGreaterThanOrEqual(12);
    expect(closest).toBeGreaterThanOrEqual(0.45 + 0.35 + 0.2 - 0.05); // no shove: never inside body contact + 0.2 m
  });
});
