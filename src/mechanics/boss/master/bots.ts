// Scripted player bots for the Shogun master bench (test-only). Real player + real kit. The player's three abilities
// are not in the kit on main yet, so the bots use STAND-INS with the shared ABILITY numbers:
//   BERSERK  5 s: his hits are not applied (deflect) and the player's view says `berserk`; 30 s cooldown.
//   FIRE     3 charges, one back every 7 s: a `throw` event (kind 'fireBolt', so he may see it) and, when it arrives
//            (distance / boltSpeed later), the burst: a 'fire' hit of 18 damage / 25 poise / a 10 m/s push if he is
//            within the burst radius of the aim point.
//   PHASE    one charge, 10 s: a 6 m teleport straight back (when the spot is free) — used to escape the delayed cut.
// Cohorts: spam · aimed mash · base-kit skilled · abilities skilled (and with each ability removed) · abilities decent
// (0.25 s reactions, 20 % missed tells) · a pure shuriken kiter · a berserk-only rusher.
import type { Action, HitInfo, InputState, ProjectileLike } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { distXZ, Rng } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import type { Player } from '../../player';
import { aimedAt } from '../../ronin/bots';
import { deliverHit, makeHit } from '../../shared/damage';
import { ABILITY, MOVE, SHOGUN_MASTER as M } from '../../shared/tuning';
import { at, engage, MASTER_ID, setupReal } from './testkit';

const DT = FIXED_DT;
export type MasterBot = 'spam' | 'aimed' | 'baseSkilled' | 'skilled' | 'decent' | 'kiter' | 'berserkRusher';
export interface Abilities {
  berserk: boolean;
  fire: boolean;
  phase: boolean;
}
export interface MasterFight {
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  closeHits: number;
  hpLeft: number;
  phaseReached: number;
  /** Damage taken, by hit kind / his attack (debug). */
  byAttack: Record<string, number>;
  trace?: string[];
}

export function masterFight(kind: MasterBot, seed: number, opts: { abilities?: Abilities; maxTime?: number; trace?: boolean; onStep?: (m: import('./master').ShogunMaster, p: import('../../player').Player, t: number) => void } = {}): MasterFight {
  const rng = new Rng(0x5a51 + seed * 7919);
  const abil: Abilities = opts.abilities ?? (kind === 'skilled' || kind === 'decent' ? { berserk: true, fire: true, phase: true } : kind === 'berserkRusher' ? { berserk: true, fire: false, phase: false } : { berserk: false, fire: false, phase: false });
  const w = setupReal(at(rng.range(-3, 3), 0, rng.range(-8, -5)));
  const p = w.player as unknown as Player;
  const m = w.master;
  w.step();
  engage(w);

  // ---- stand-in abilities
  let berserkUntil = -Infinity;
  let berserkReady = 0;
  let fireCharges: number = ABILITY.fire.charges;
  let fireRecharge = 0;
  let phaseReady = 0;
  const bursts: { at: number; aim: { x: number; y: number; z: number } }[] = [];
  const realHit = p.receiveHit.bind(p);
  (p as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => (w.sim.time < berserkUntil ? { applied: false, damage: 0, killed: false } : realHit(h, c as never));
  const realView = p.view.bind(p);
  (p as unknown as { view: () => unknown }).view = () => ({ ...realView(), ...(w.sim.time < berserkUntil ? { berserk: true } : {}) });
  const useBerserk = () => {
    if (!abil.berserk || w.sim.time < berserkReady) return false;
    berserkUntil = w.sim.time + ABILITY.berserk.duration;
    berserkReady = berserkUntil + ABILITY.berserk.cooldown;
    return true;
  };
  const useFire = () => {
    if (!abil.fire || fireCharges <= 0) return false;
    fireCharges--;
    const from = { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z };
    const aim = { x: m.pos.x, y: m.pos.y + 1, z: m.pos.z };
    const d = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z) || 1;
    const v = { x: ((aim.x - from.x) / d) * ABILITY.fire.boltSpeed, y: ((aim.y - from.y) / d) * ABILITY.fire.boltSpeed, z: ((aim.z - from.z) / d) * ABILITY.fire.boltSpeed };
    w.sim.events.emit('throw', { ownerId: p.id, projectileId: 99999, pos: from, vel: v, kind: 'fireBolt' });
    bursts.push({ at: w.sim.time + ABILITY.fire.startup + d / ABILITY.fire.boltSpeed, aim });
    return true;
  };
  const usePhase = () => {
    if (!abil.phase || w.sim.time < phaseReady) return false;
    const away = { x: p.pos.x - m.pos.x, z: p.pos.z - m.pos.z };
    const l = Math.hypot(away.x, away.z) || 1;
    for (const s of [1, 0.6]) {
      const to = { x: p.pos.x + (away.x / l) * ABILITY.phase.distance * s, y: p.pos.y + 0.05, z: p.pos.z + (away.z / l) * ABILITY.phase.distance * s };
      if (w.sim.physics.isFree(bodyBox({ pos: to, radius: 0.35, height: 1.7 })) && m.inArena(to)) {
        p.pos.x = to.x;
        p.pos.z = to.z;
        phaseReady = w.sim.time + ABILITY.phase.recharge;
        return true;
      }
    }
    return false;
  };
  const tickAbilities = () => {
    if (fireCharges < ABILITY.fire.charges) {
      fireRecharge += DT;
      if (fireRecharge >= ABILITY.fire.recharge) {
        fireCharges++;
        fireRecharge = 0;
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      if (w.sim.time < bursts[i].at) continue;
      const b = bursts.splice(i, 1)[0];
      if (m.alive() && distXZ(m.pos, b.aim) <= ABILITY.fire.burstRadius) {
        const h = makeHit(p, m, { kind: 'fire', damage: ABILITY.fire.damage, poiseDamage: ABILITY.fire.poise, knockback: 0 });
        h.pos = { ...b.aim };
        const dx = m.pos.x - b.aim.x;
        const dz = m.pos.z - b.aim.z;
        const dl = Math.hypot(dx, dz) || 1;
        h.knockback = { x: (dx / dl) * ABILITY.fire.knockback, y: 0, z: (dz / dl) * ABILITY.fire.knockback };
        deliverHit(w.ctx(), m, h);
      }
    }
  };

  // ---- tells
  const trace: string[] = [];
  const tells: { t: number; kind: string; dur: number; miss: boolean; react: number; third: boolean }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== MASTER_ID) return;
    if (opts.trace) trace.push(`${w.sim.time.toFixed(2)} TELL ${e.kind} ${e.duration} d ${distXZ(p.pos, m.pos).toFixed(2)} mode ${p.motor.mode} state ${m.debug().state}/${m.debug().chainCut}`);
    tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, miss: kind === 'decent' && rng.next() < 0.2, react: kind === 'decent' ? 0.25 + rng.range(-0.04, 0.04) : 0, third: e.kind === 'slash' && Math.abs(e.duration - M.chain.gaps[1]) < 1e-9 });
  });
  let pips = 0;
  const hitTimes: number[] = [];
  const byAttack: Record<string, number> = {};
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id || e.damage <= 0) return;
    const d = m.debug();
    const key = `${e.kind}/${d.attack ?? d.state}${d.state === 'chain' ? d.chainCut : ''}`;
    if (opts.trace) trace.push(`${w.sim.time.toFixed(2)} HIT ${key} d ${distXZ(p.pos, m.pos).toFixed(2)} mode ${p.motor.mode}`);
    byAttack[key] = (byAttack[key] ?? 0) + e.damage;
  });
  w.sim.events.on('playerDamaged', (e) => {
    pips += e.amount;
    if (e.amount > 0) hitTimes.push(w.sim.time);
  });
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  /** The escape direction (camera-relative to a camera behind the player facing him): of back / left / right, the one
   *  whose end point (`dist` m) is open floor in the hall and farthest from him — a cornered player rolls sideways. */
  const escape = (dist: number, prefer: Action = 'back'): Action => {
    const ax = p.pos.x - m.pos.x;
    const az = p.pos.z - m.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const back = { x: ax / l, z: az / l };
    const dirs: [Action, { x: number; z: number }][] = [
      ['back', back],
      ['left', { x: -back.z, z: back.x }],
      ['right', { x: back.z, z: -back.x }],
    ];
    let best: Action = prefer;
    let bestD = -Infinity;
    for (const [a, v] of dirs) {
      const to = { x: p.pos.x + v.x * dist, y: p.pos.y + 0.1, z: p.pos.z + v.z * dist };
      if (!m.inArena(to) || !w.sim.physics.isFree(bodyBox({ pos: to, radius: 0.4, height: 1.6 }))) continue;
      // farthest from him, and away from the hall's walls (a cornered player has no roll left)
      const r = m.arenaRect();
      const clear = Math.min(to.x - r.x0, r.x1 - to.x, to.z - r.z0, r.z1 - to.z);
      const dd = Math.hypot(to.x - m.pos.x, to.z - m.pos.z) + Math.min(clear, 4) * 0.8 + (a === prefer ? 0.5 : 0);
      if (dd > bestD) {
        bestD = dd;
        best = a;
      }
    }
    return best;
  };
  let n = 0;
  let lastAtk = -99;
  const open = () => {
    const st = m.debug().state;
    return st === 'recover' || st === 'stun' || st === 'stagger' || m.exposed();
  };
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    const d = distXZ(p.pos, m.pos);
    if (kind === 'spam') return n % 7 === 0 ? aimedAt(p, m, d > 2 ? ['forward'] : [], ['attack']) : aimedAt(p, m, d > 2 ? ['forward'] : []);
    if (kind === 'aimed') return n % 7 === 0 ? aimedAt(p, m, d > 1.8 ? ['forward'] : [], ['attack']) : aimedAt(p, m, d > 1.8 ? ['forward'] : []);
    if (kind === 'kiter') {
      const mv: Action[] = d < 9 ? ['back'] : d > 13 ? ['forward'] : [];
      return n % 12 === 0 ? aimedAt(p, m, mv, ['throw']) : aimedAt(p, m, mv);
    }
    if (kind === 'berserkRusher') {
      if (now >= berserkReady) useBerserk();
      return n % 7 === 0 ? aimedAt(p, m, d > 1.8 ? ['forward', 'sprint'] : [], ['attack']) : aimedAt(p, m, d > 1.8 ? ['forward', 'sprint'] : []);
    }
    // the readers: skilled (abilities or not) and decent
    const st = m.debug().state;
    // a cast: break it — Fire burst, else three shurikens
    if (st === 'levitate' || st === 'cast') {
      if (useFire()) return aimedAt(p, m, []);
      return n % 10 === 0 ? aimedAt(p, m, [], ['throw']) : aimedAt(p, m, []);
    }
    // phase 3 flurries: berserk through them
    if (m.debug().phase === 3 && st === 'chainWindup' && useBerserk()) return aimedAt(p, m, []);
    const urgent = tells.filter((t) => !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3).sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent && now >= berserkUntil) {
      const left = urgent.dur - (now - urgent.t);
      // the delayed third cut: phase away from it (when the ability is there)
      if (urgent.third && left <= 0.2 && left > 0 && usePhase()) return aimedAt(p, m, []);
      if (left <= LEAD * DT && left > 0 && p.motor.mode !== 'dodge') {
        if (opts.trace) trace.push(`${now.toFixed(2)} ROLL ${urgent.kind} d ${d.toFixed(2)}`);
        return aimedAt(p, m, [escape(3.4, urgent.kind === 'rush' ? 'left' : urgent.kind === 'leap' ? 'right' : 'back')], ['dodge']);
      }
      if (left > 0) return aimedAt(p, m, []);
    }
    // his fire bolts: roll out of one about to arrive
    for (const pr of w.sim.projectiles as ProjectileLike[]) {
      const v = pr.view();
      if (v.kind !== 'fireBolt' || v.owner !== 'enemy') continue;
      const dd = Math.hypot(v.pos.x - p.pos.x, v.pos.y - (p.pos.y + 1), v.pos.z - p.pos.z);
      if (dd < 3.2 && p.motor.mode !== 'dodge') return aimedAt(p, m, [escape(3.4, 'left')], ['dodge']);
    }
    // punish his openings (never two light hits outside one: the counter)
    if (open() || now < berserkUntil) {
      if (d > 1.8) return aimedAt(p, m, ['forward', 'sprint']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, m, [], ['attack']);
      }
      if ((st === 'stun' || st === 'stagger') && abil.fire && fireCharges > 1 && useFire()) return aimedAt(p, m, []);
      return aimedAt(p, m, []);
    }
    // otherwise: wait just outside his chain range, facing him — and drift away from the walls
    if (d < 3.4) return aimedAt(p, m, [escape(2.0)]);
    if (d > 4.6) return aimedAt(p, m, ['forward']);
    {
      const r = m.arenaRect();
      const clear = Math.min(p.pos.x - r.x0, r.x1 - p.pos.x, p.pos.z - r.z0, r.z1 - p.pos.z);
      if (clear < 4) {
        const side = escape(2.0, 'left');
        if (side !== 'back') return aimedAt(p, m, [side]);
      }
    }
    return emptyInput() && aimedAt(p, m, []);
  };
  let t = 0;
  const maxT = opts.maxTime ?? 300;
  let phaseReached = 1;
  for (let k = 0; k < Math.round(maxT / DT) && m.alive() && p.alive(); k++) {
    w.step(policy());
    opts.onStep?.(m, p, w.sim.time);
    if (opts.trace && (m.debug().state === 'chain' || m.debug().state === 'chainWindup')) trace.push(`${w.sim.time.toFixed(2)}   · ${m.debug().state}/${m.debug().chainCut} d ${distXZ(p.pos, m.pos).toFixed(2)} you ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)} ${p.motor.mode} him ${m.pos.x.toFixed(1)},${m.pos.z.toFixed(1)}`);
    tickAbilities();
    phaseReached = Math.max(phaseReached, m.debug().phase);
    t += DT;
  }
  let close = 0;
  for (let i = 1; i < hitTimes.length; i++) if (hitTimes[i] - hitTimes[i - 1] < 0.25 - 1e-6) close++;
  return { won: !m.alive(), died: !p.alive(), t, pipsLost: pips, closeHits: close, hpLeft: m.hp(), phaseReached, byAttack, trace };
}
