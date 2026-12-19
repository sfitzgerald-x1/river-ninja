// PHASE vs INVINCIBILITY — the bench's Phase policies and its hit / uptime instrumentation (test-only: imported by
// phase.measure.test.ts and phaseboss.measure.test.ts; never by game code). The user: "We should make sure that
// constant phazing doesnt make you invincible, if so, we need to add some limit to it" — ruled (the lead, after the
// bench): no limit; constant phasing loses to every boss, squads and heavies.
//
//   (A) PHASE ON TELL — a bot's own plan, every roll press turned into a Phase step (sideways / away).
//   (B) CONSTANT PHASER — a step on every lockout expiry circling the target (two per jump in the air, a jump every
//       2 s), attacks in every gap, never rolls, never reads a tell.
//   (C) PHASE MASHER — the attack button every 4 frames and a step on every lockout expiry.
//   ROLL SPAMMER — spam + a roll on every cooldown expiry (the comparison: 45 % protected uptime against Phase's 20 %).
import type { Actor, HitInfo, InputState, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Rng } from '../../core/math';
import { ABILITY, MOVE } from '../shared/tuning';
import { decentBot, hintFor, mash4Bot, spamBot, type BotMaker, type BotSense } from './bench';

/** What one fight did to the player: hits that reached receiveHit and what refused them; protected ticks. */
export interface PhaseTally {
  /** Enemy hits (damage > 0) that reached the player's receiveHit. */
  arrived: number;
  /** …refused by a Phase step's i-frames / a roll's i-frames / the post-hurt grace; or taken. */
  stepIframe: number;
  dodgeIframe: number;
  grace: number;
  taken: number;
  /** Living ticks; ticks protected by a step's i-frames / a roll's; ticks of a step's 0.1 s vanish. */
  ticks: number;
  stepTicks: number;
  dodgeTicks: number;
  vanishTicks: number;
  /** Phase steps applied (abilityUsed phase with `to`), enemy telegraphs seen. */
  steps: number;
  tells: number;
  /** The hit kind of each killing blow. */
  deathBy: string[];
}
export const zeroTally = (): PhaseTally => ({ arrived: 0, stepIframe: 0, dodgeIframe: 0, grace: 0, taken: 0, ticks: 0, stepTicks: 0, dodgeTicks: 0, vanishTicks: 0, steps: 0, tells: 0, deathBy: [] });

type Inner = { body: { dodgeInvulnerable: boolean }; directive: { invulnerable?: boolean; vanish?: boolean; berserk?: boolean } };
/** Wrap a REAL Player (createPlayer) so every arriving enemy hit and every living tick is counted into `tally()`. */
export function instrumentPlayer<P extends Actor>(p: P, tally: () => PhaseTally): P {
  const inner = p as unknown as Inner;
  const recv = p.receiveHit.bind(p);
  p.receiveHit = (hit: HitInfo, ctx: SimContext) => {
    if (hit.attackerId === p.id || hit.damage <= 0 || !p.alive()) return recv(hit, ctx);
    const T = tally();
    T.arrived++;
    const r = recv(hit, ctx);
    if (inner.body.dodgeInvulnerable) T.dodgeIframe++;
    else if (inner.directive.invulnerable && !inner.directive.berserk) T.stepIframe++;
    else if (!r.applied) T.grace++;
    else {
      T.taken++;
      if (!p.alive()) T.deathBy.push(hit.kind);
    }
    return r;
  };
  const upd = p.update.bind(p);
  p.update = (ctx: SimContext) => {
    upd(ctx);
    if (!p.alive()) return;
    const T = tally();
    T.ticks++;
    if (inner.body.dodgeInvulnerable) T.dodgeTicks++;
    else if (inner.directive.invulnerable && !inner.directive.berserk) T.stepTicks++;
    if (inner.directive.vanish) T.vanishTicks++;
  };
  return p;
}

const nearest = (s: BotSense) => s.enemies.reduce<BotSense['enemies'][number] | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
const setPress = (i: InputState, a: string) => void ((i.pressed as Record<string, boolean>)[a] = true);

/** (A)'s transform: a roll press becomes a Phase step (a forward roll: sideways — a step never ends in a body). */
export function rollToPhase(i: InputState, rng: Rng): InputState {
  const pr = i.pressed as Record<string, boolean>;
  if (!pr.dodge) return i;
  const out: InputState = { ...i, pressed: { ...i.pressed } as never, move: { ...i.move } };
  const q = out.pressed as Record<string, boolean>;
  q.dodge = false;
  q.ability3 = true;
  if (Math.hypot(out.move.x, out.move.y) < 0.3 || out.move.y > 0.5) out.move = { x: rng.next() < 0.5 ? -1 : 1, y: -0.3 };
  return out;
}
/** (A) PHASE ON TELL on the combat bench: the decent bot with every roll turned into a step. */
export const phaseOnTellBot: BotMaker = (rng) => {
  const inner = decentBot(hintFor())(rng);
  return (s) => rollToPhase(inner(s), rng);
};
/** (B) CONSTANT PHASER. */
export const constantPhaserBot: BotMaker = () => {
  let lastAtk = -Infinity;
  let lastStep = -Infinity;
  let lastJump = -Infinity;
  let side = 1;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const d = s.dist(near);
    const pressed: string[] = [];
    if (d <= 3.5 && s.t - lastAtk >= 7 * FIXED_DT - 1e-9) {
      lastAtk = s.t;
      pressed.push('attack');
    }
    if (s.me.grounded && s.t - lastJump >= 2) {
      lastJump = s.t;
      pressed.push('jump');
    }
    const i = s.aim(s.chest(near), d > 3 ? ['forward'] : [side > 0 ? 'left' : 'right'], pressed);
    if (s.t - lastStep >= ABILITY.phase.stepLockout - 1e-9) {
      lastStep = s.t;
      side = -side;
      setPress(i, 'ability3');
      i.move = d > 6 ? { x: 0, y: 1 } : { x: side, y: 0 }; // round the target (toward him when far)
    }
    return i;
  };
};
/** (C) PHASE MASHER. */
export const phaseMasherBot: BotMaker = (rng) => {
  const mash = mash4Bot(rng);
  let lastStep = -Infinity;
  return (s) => {
    const i = mash(s);
    if (nearest(s) && s.t - lastStep >= ABILITY.phase.stepLockout - 1e-9) {
      lastStep = s.t;
      setPress(i, 'ability3');
      i.move = { x: rng.next() < 0.5 ? -1 : 1, y: rng.next() < 0.5 ? 0 : -1 };
    }
    return i;
  };
};
/** ROLL SPAMMER (the comparison). */
export const rollSpamBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  let last = -Infinity;
  return (s) => {
    const i = spam(s);
    if (nearest(s) && s.t - last >= MOVE.dodgeCooldown - 1e-9) {
      last = s.t;
      setPress(i, 'dodge');
      i.move = { x: rng.next() < 0.5 ? -1 : 1, y: 0 };
    }
    return i;
  };
};
