// HEAVY-GUARD — the bench: ONE heavy alone on flat open ground, the REAL player and kit, bots under the honest bench
// standard (§11.17: a tell gets a reaction time and a miss chance rolled ONCE per
// occurrence from its first frame; what follows a recognised attack — its recovery — is anticipated; nothing fires on a
// first frame unless it is anticipated; no bot changes its plan to fish for a reward):
//   masher  — stands in front, attacks every 4 frames, never dodges, walks back in after a shove
//   trader  — the masher, but on a noticed wind-up (decent's reaction and miss) it stops attacking and steps back 2 m
//             until the swing is over, then walks back in and mashes again
//   decent  — dodges his tells (0.25 s ± 0.04 reaction, 20 % missed), punishes recoveries and staggers
//   skilled — the same answers with a seeded 0–3 frame delay and no misses
//   masher+berserk — the masher pressing X (Berserk) whenever it is ready
//   punisher — the FRONT PUNISHER: today's decent policy unchanged (dodges back, punishes recoveries from the front)
//   flanker / flanker-skilled — answer each swing TOWARD HIS FLANK (roll through the sweep and the riposte, sidestep the
//             cleave, roll sideways from the thrust), walk round to his back for his recovery and punish there; in his
//             neutral they circle to his back (outrunning his turn); decent's / skilled's reactions
// MEASURE=1 only (GBOTS=a,b to choose bots, GSEEDS=n seeds): up to 90 s. An always-on smoke runs one seed of each.
import { describe, it } from 'vitest';
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { distXZ, Rng } from '../../core/math';
import type { Player } from '../player';
import { HEAVY, MOVE } from '../shared/tuning';
import { aimed } from './bots';
import type { HeavyActor } from './heavy';
import { at, flatLevel, setupReal, spawn } from './testkit';

const DT = FIXED_DT;
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';
type Bot = 'masher' | 'trader' | 'decent' | 'skilled' | 'masher+berserk' | 'decent+berserk+fire' | 'punisher' | 'flanker' | 'flanker-skilled';
const ALL: Bot[] = ['masher', 'trader', 'masher+berserk', 'punisher', 'flanker', 'flanker-skilled'];
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Result {
  won: boolean;
  died: boolean;
  t: number;
  pips: number;
  hisHits: Record<string, number>;
  dealt: Record<string, number>;
  poiseBreaks: number;
  buckles: number;
  shoves: number;
  heavyHp: number;
  hpAfterBerserk: number | null;
  berserks: number;
  fires: number;
}

const side = (h: HeavyActor, p: Actor): 'front' | 'flank' | 'back' => {
  const dx = p.pos.x - h.pos.x;
  const dz = p.pos.z - h.pos.z;
  const a = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - h.yaw), Math.cos(Math.atan2(dx, dz) - h.yaw))) * (180 / Math.PI);
  return a <= 55 ? 'front' : a >= 125 ? 'back' : 'flank';
};
const stateOf = (action: string): string => (action === 'none' ? 'neutral' : action === 'windup' || action === 'active' ? 'windup' : action);

export function guardFight(kind: Bot, seed: number, maxT = 90): Result {
  const rng = new Rng(0x6a7d + seed * 977);
  const bearing = rng.range(-0.6, 0.6);
  const dist = rng.range(4, 6);
  const c = at(Math.sin(bearing) * dist, 0, Math.cos(bearing) * dist);
  const w = setupReal([spawn(301, c, bearing + Math.PI)], at(0, 0, 0), flatLevel(), bearing);
  const p = w.player as unknown as Player;
  const h = w.heavies[0] as HeavyActor;
  const withB = kind === 'masher+berserk' || kind === 'decent+berserk+fire';
  const withF = kind === 'decent+berserk+fire';
  const combat = (w.player as unknown as { combat?: { grantAbility?(id: string): void } }).combat;
  const kit = (w as unknown as Any).kit ?? null;
  const grant = (id: string) => (combat?.grantAbility ?? kit?.combat?.grantAbility)?.call(combat ?? kit?.combat, id);
  if (withB) grant('berserk');
  if (withF) grant('fire');
  const abil = (id: string) => ((p.hud() as { abilities?: { id: string; unlocked: boolean; cooldown: number; active?: number; charges?: number }[] }).abilities ?? []).find((a) => a.id === id);
  let berserks = 0;
  let fires = 0;
  let berserkAt = -1;
  let hpAfterBerserk: number | null = null;
  w.sim.events.on('abilityUsed', (e) => {
    if (e.ownerId !== p.id) return;
    if (e.id === 'berserk') {
      berserks++;
      if (berserkAt < 0) berserkAt = w.sim.time;
    }
    if (e.id === 'fire') fires++;
  });
  w.step();
  (h as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...p.pos }, 'group');
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  const skDelay = kind === 'skilled' || kind === 'flanker-skilled' ? Math.floor(rng.next() * 4) * DT : 0;
  const honest = kind === 'decent' || kind === 'trader' || kind === 'decent+berserk+fire' || kind === 'punisher' || kind === 'flanker';
  const flanker = kind === 'flanker' || kind === 'flanker-skilled';
  const tells: { t: number; kind: string; dur: number; miss: boolean; react: number; done: boolean }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== h.id) return;
    tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, miss: honest && rng.next() < 0.2, react: honest ? 0.25 + rng.range(-0.04, 0.04) : skDelay, done: false });
  });
  let pips = 0;
  const hisHits: Record<string, number> = {};
  w.sim.events.on('playerDamaged', (e) => {
    pips += e.amount;
    const k = h.debug().attack ?? 'other';
    hisHits[k] = (hisHits[k] ?? 0) + 1;
  });
  const dealt: Record<string, number> = {};
  let preAction = 'none';
  w.sim.events.on('hit', (e) => {
    if (e.attackerId !== p.id || e.targetId !== h.id) return;
    const k = `${side(h, p)}/${stateOf(preAction)}`;
    dealt[k] = (dealt[k] ?? 0) + e.damage;
  });
  let poiseBreaks = 0;
  let buckles = 0;
  let n = 0;
  let lastAtk = -99;
  let holdCharge = 0;
  let sidestepUntil = -1;
  let sideSign = 1;
  let backUntil = -1;
  let backFrom = 0;
  // the trader: mash in front, stepping back 2 m for each NOTICED swing
  const mashIn = (): InputState => {
    const go: Action[] = distXZ(p.pos, h.pos) > 1.9 ? ['forward'] : [];
    return n % 4 === 0 ? aimed(p, h, go, ['attack']) : aimed(p, h, go);
  };
  const policy = (): InputState => {
    const i = basePolicy();
    if (kind === 'decent+berserk+fire' && !i.pressed.dodge) {
      // abilities when ready (the Empress bench's policy): Berserk once his opening is noticed and he is close; Fire at
      // him whenever a charge is ready and no tell is being answered
      const d = h.debug();
      const b = abil('berserk');
      if (b && b.unlocked && b.cooldown <= 0 && !b.active && (d.action === 'recover' || d.action === 'stagger') && distXZ(p.pos, h.pos) < 6) i.pressed.ability1 = true;
      const f = abil('fire');
      const answering = tells.some((t) => !t.miss && w.sim.time - t.t >= t.react && w.sim.time - t.t < t.dur + 0.3);
      if (f && f.unlocked && (f.charges ?? (f.cooldown <= 0 ? 1 : 0)) >= 1 && !answering && distXZ(p.pos, h.pos) < 12 && !i.pressed.attack) i.pressed.ability2 = true;
    }
    return i;
  };
  const basePolicy = (): InputState => {
    n++;
    const now = w.sim.time;
    if (kind === 'masher' || kind === 'masher+berserk') {
      const i = mashIn();
      const b = withB ? abil('berserk') : undefined;
      if (b && b.unlocked && b.cooldown <= 0 && !b.active) i.pressed.ability1 = true; // X as the fight starts (and whenever ready)
      return i;
    }
    const noticed = tells.filter((t) => !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3);
    if (kind === 'trader') {
      const fresh = noticed.find((t) => !t.done);
      if (fresh) {
        fresh.done = true;
        const a = h.debug().attack;
        const active = a === 'cleave' ? HEAVY.cleave.active : a === 'thrust' ? HEAVY.thrust.active : a === 'shove' ? HEAVY.shove.active : HEAVY.sweep.active;
        backUntil = fresh.t + fresh.dur + active + 0.05;
        backFrom = distXZ(p.pos, h.pos);
      }
      if (now < backUntil) return aimed(p, h, distXZ(p.pos, h.pos) < backFrom + 2 ? ['back'] : []);
      return mashIn();
    }
    if (flanker) return flank(noticed);
    // decent / skilled / punisher: the noticed tell (the soonest strike)
    const urgent = noticed.sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent) {
      const left = urgent.dur - (now - urgent.t);
      holdCharge = 0;
      if (urgent.kind === 'slam' && left > -0.15) {
        if (sidestepUntil < now) {
          sidestepUntil = now + left + 0.15;
          sideSign = n % 2 ? 1 : -1;
        }
        return aimed(p, h, [sideSign > 0 ? 'right' : 'left']);
      }
      const dodging = p.motor.mode === 'dodge';
      if ((urgent.kind === 'sweep' || urgent.kind === 'slash') && left <= LEAD * DT && left > 0 && !dodging) return aimed(p, h, ['forward'], ['dodge']);
      if (urgent.kind === 'thrust' && left <= LEAD * DT && left > 0 && !dodging) return aimed(p, h, ['right'], ['dodge']);
      if (left > 0) return aimed(p, h, distXZ(p.pos, h.pos) < 3 ? ['back'] : []);
    }
    // punish his recovery / stagger (anticipated: it follows a recognised swing or his own poise break)
    const d = h.debug();
    if (d.action === 'recover' || d.action === 'stagger') {
      const dist = distXZ(p.pos, h.pos);
      if (dist > 1.9) return aimed(p, h, ['forward']);
      const left = d.action === 'stagger' ? HEAVY.staggerTime - d.actionT : (d.attack === 'cleave' ? HEAVY.cleave.recover : d.attack === 'thrust' ? HEAVY.thrust.recover : HEAVY.sweep.recover) - d.actionT;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return aimed(p, h, []);
        }
        return aimed(p, h, ['attack']);
      }
      if (d.action === 'recover' && d.poise <= 40 && left >= 1.1) {
        holdCharge = DT;
        return aimed(p, h, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimed(p, h, [], ['attack']);
      }
      return aimed(p, h, []);
    }
    holdCharge = 0;
    const dist = distXZ(p.pos, h.pos);
    if (dist > 3.0) return aimed(p, h, ['forward']);
    if (dist < 2.4) return aimed(p, h, ['back']);
    return aimed(p, h, []);
  };
  // ---- the flankers: his back is the target
  /** Move toward plan point q (camera aimed at him), optionally sprinting / pressing. */
  const toward = (q: { x: number; z: number }, down: Action[] = ['forward'], pressed: Action[] = []): InputState => {
    const yq = Math.atan2(q.x - p.pos.x, q.z - p.pos.z);
    const yh = Math.atan2(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    return aimed(p, h, down, pressed, yq - yh);
  };
  /** A point on a circle of radius r round him, `ang` rad from his facing (π = straight behind). */
  const round = (ang: number, r: number) => ({ x: h.pos.x + Math.sin(h.yaw + ang) * r, z: h.pos.z + Math.cos(h.yaw + ang) * r });
  const myAngle = () => Math.atan2(Math.sin(Math.atan2(p.pos.x - h.pos.x, p.pos.z - h.pos.z) - h.yaw), Math.cos(Math.atan2(p.pos.x - h.pos.x, p.pos.z - h.pos.z) - h.yaw));
  let rollSide: Action = 'right';
  const flank = (noticed: typeof tells): InputState => {
    const now = w.sim.time;
    const urgent = noticed.sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    const dodging = p.motor.mode === 'dodge';
    const ang = myAngle();
    const sideSgn = ang >= 0 ? 1 : -1; // the side of him the player is on
    if (urgent) {
      const left = urgent.dur - (now - urgent.t);
      holdCharge = 0;
      if (left > 0) {
        // answer each swing toward his flank: through the sweep / riposte, sideways from the cleave / thrust
        if (urgent.kind === 'slam') {
          if (sidestepUntil < now) {
            sidestepUntil = now + left + 0.15;
            sideSign = sideSgn;
          }
          return aimed(p, h, [sideSign > 0 ? 'left' : 'right'], [], 0);
        }
        if (left <= LEAD * DT && !dodging) {
          if (urgent.kind === 'sweep' || urgent.kind === 'slash') return aimed(p, h, ['forward'], ['dodge']);
          rollSide = sideSgn > 0 ? 'left' : 'right';
          return aimed(p, h, [rollSide], ['dodge']);
        }
        return aimed(p, h, distXZ(p.pos, h.pos) < 2 ? ['back'] : []);
      }
    }
    const d = h.debug();
    const behind = Math.abs(ang) >= (125 * Math.PI) / 180;
    const flankOrBack = Math.abs(ang) > (60 * Math.PI) / 180;
    const dist = distXZ(p.pos, h.pos);
    if (d.action === 'recover' || d.action === 'stagger') {
      // he does not turn in his recovery: walk round to his back, then punish (a charged spin when it fits)
      if (!flankOrBack || dist > 1.9) {
        if (d.action === 'stagger' && dist <= 1.9) return attack(true);
        return toward(round(Math.PI * (ang >= 0 ? 0.85 : -0.85), 1.4), ['forward', 'sprint']);
      }
      return attack(d.action === 'stagger' || behind);
    }
    holdCharge = 0;
    // neutral: circle to his back, outrunning his turn; strike when there
    if (flankOrBack && dist <= 1.9) return attack(true);
    const target = round(ang + sideSgn * 0.9 + (Math.abs(ang) > Math.PI - 0.9 ? 0 : 0), dist > 3 ? 2.2 : 2.0);
    return toward(target, ['forward', 'sprint']);
  };
  /** Punish: the combo every 9 frames, or a charged spin into a long recovery once his poise is low. */
  const attack = (open: boolean): InputState => {
    const d = h.debug();
    const left = d.action === 'stagger' ? HEAVY.staggerTime - d.actionT : d.action === 'recover' ? (d.attack === 'cleave' ? HEAVY.cleave.recover : d.attack === 'thrust' ? HEAVY.thrust.recover : HEAVY.sweep.recover) - d.actionT : 0;
    if (holdCharge > 0) {
      holdCharge += DT;
      if (holdCharge >= 0.95 || left < 0.25) {
        holdCharge = 0;
        return aimed(p, h, []);
      }
      return aimed(p, h, ['attack']);
    }
    if (open && d.action === 'recover' && d.poise <= 40 && left >= 1.1) {
      holdCharge = DT;
      return aimed(p, h, ['attack'], ['attack']);
    }
    if (n - lastAtk >= 9) {
      lastAtk = n;
      return aimed(p, h, [], ['attack']);
    }
    return aimed(p, h, []);
  };
  let t = 0;
  let prev = 'none';
  for (let k = 0; k < Math.round(maxT / DT) && h.alive() && p.alive(); k++) {
    preAction = h.debug().action;
    w.step(policy());
    t += DT;
    const a = h.debug().action;
    if (a === 'stagger' && prev !== 'stagger') {
      if ((h as unknown as Any).buckled) buckles++;
      else poiseBreaks++;
    }
    prev = a;
    if (hpAfterBerserk === null && berserkAt >= 0 && w.sim.time >= berserkAt + 5 - 1e-9) hpAfterBerserk = h.hp();
  }
  if (hpAfterBerserk === null && berserkAt >= 0) hpAfterBerserk = h.hp();
  const shoves = w.events('enemyTelegraph', (e) => e.kind === 'slash' && e.enemyId === h.id).length;
  return { won: !h.alive(), died: !p.alive(), t, pips, hisHits, dealt, poiseBreaks, buckles, shoves, heavyHp: h.hp(), hpAfterBerserk, berserks, fires };
}

const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const sum = (rs: Record<string, number>[]) => {
  const o: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r)) o[k] = (o[k] ?? 0) + v;
  return o;
};
const per = (o: Record<string, number>, n: number) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / n).toFixed(1)]));

describe('HEAVY-GUARD bench smoke (always on): every bot fights one seed to an end without throwing', () => {
  it('six bots × seed 1', () => {
    for (const b of ALL) {
      const r = guardFight(b, 1, 40);
      if (!(r.won || r.died || r.t >= 40 - 1e-6)) throw new Error(`${b}: no end`);
    }
  }, 600_000);
});

describe.runIf(MEASURE)('HEAVY-GUARD bench (one heavy alone, real player + kit, 20 seeds, up to 90 s)', () => {
  it('per bot: wins, median time to kill, pips lost, his hits by attack, damage dealt by side × state, poise breaks', () => {
    const rows: string[] = [];
    for (const b of ((globalThis as Any).process?.env?.GBOTS?.split(',') ?? ALL) as Bot[]) {
      const rs = Array.from({ length: Number((globalThis as Any).process?.env?.GSEEDS ?? 20) }, (_, s) => guardFight(b, s + 1));
      const wins = rs.filter((r) => r.won);
      const n = rs.length;
      rows.push(
        `${b.padEnd(8)} won ${wins.length}/${n} (died ${rs.filter((r) => r.died).length}) · median kill ${wins.length ? med(wins.map((r) => r.t)).toFixed(1) : '–'} s · pips lost a fight ${(rs.reduce((s, r) => s + r.pips, 0) / n).toFixed(1)} (median ${med(rs.map((r) => r.pips))}) · median fight ${med(rs.map((r) => r.t)).toFixed(1)} s · his HP left when he won (median) ${rs.some((r) => r.died) ? med(rs.filter((r) => r.died).map((r) => r.heavyHp)).toFixed(0) : '–'}` +
          ` · his hits a fight ${JSON.stringify(per(sum(rs.map((r) => r.hisHits)), n))} · shove tells ${(rs.reduce((s, r) => s + r.shoves, 0) / n).toFixed(1)}` +
          ` · damage dealt a fight by side/state ${JSON.stringify(per(sum(rs.map((r) => r.dealt)), n))} · poise breaks ${(rs.reduce((s, r) => s + r.poiseBreaks, 0) / n).toFixed(2)}, buckles ${(rs.reduce((s, r) => s + r.buckles, 0) / n).toFixed(2)}` +
          ` · his HP after the first Berserk window (median) ${rs.some((r) => r.hpAfterBerserk !== null) ? med(rs.filter((r) => r.hpAfterBerserk !== null).map((r) => r.hpAfterBerserk as number)).toFixed(0) : '–'} · berserks ${(rs.reduce((s, r) => s + r.berserks, 0) / n).toFixed(1)}, fires ${(rs.reduce((s, r) => s + r.fires, 0) / n).toFixed(1)} a fight`,
      );
      console.log(`GUARD ${rows[rows.length - 1]}`);
    }
  }, 3_600_000);
});
