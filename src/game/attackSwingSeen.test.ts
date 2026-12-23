// THE ATTACK SWING NEVER GIVES AWAY WHO HAS VANISHED: the real enemies that fade (the Hollow Ronin, a white, a wisp), filmed
// through `swingTarget`. The Ronin is the one it was made for: he stays alive() while he is invisible.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor } from '../core/contract';
import { emptyInput } from '../core/input';
import { yawOf } from '../core/math';
import type { Sim } from '../core/sim';
import { alertOn, flatLevel, setup as setupWhite, spawn } from '../mechanics/phantom/testkit';
import { at, engage, graveyard, roninSpawns, setupReal } from '../mechanics/ronin/testkit';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import type { PlayerActor } from '../mechanics/shared/player';
import { chestOf } from '../mechanics/shared/targeting';
import { PHANTOM } from '../mechanics/shared/tuning';
import { WispActor } from '../mechanics/wisp/wisp';
import { AttackSwing, swingTarget } from './attackSwing';

type Rule = typeof swingTarget;
/** The rule before `swingTarget`: alive and in the line of sight, seen or not. */
const oldRule: Rule = (actors, physics, player, id) => {
  const a = actors.find((o) => o.id === id && o.alive());
  return a && physics.lineOfSight(chestOf(player), chestOf(a)) ? a.pos : null;
};
interface Frame { presence: number; alive: boolean; turned: boolean }
const steps = (s: number): number => Math.round(s / FIXED_DT);
const presenceOf = (a: Actor): number => a.view().presence ?? 1;
const hidden = (f: Frame): boolean => f.presence < PHANTOM.hittablePresence;

/** One sim step. He only stands there and is struck: his health is filled up first, so that no film ends with his death. */
function step(w: { sim: Sim; player: PlayerActor }): void {
  w.player.heal?.(w.player.maxHp());
  w.sim.step(emptyInput(), FIXED_DT);
}

/** He attacks `enemy`, his back to it, in the step in which it begins to fade; then 3 s, a frame a step. */
function film(w: { sim: Sim; player: PlayerActor }, enemy: Actor, rule: Rule, fading: () => boolean = () => presenceOf(enemy) < 1): Frame[] {
  for (let i = 0; i < steps(8) && !fading(); i++) step(w);
  expect(fading(), 'it begins to fade').toBe(true);
  const swing = new AttackSwing(), p = w.player, out: Frame[] = [];
  let yaw = yawOf({ x: enemy.pos.x - p.pos.x, y: 0, z: enemy.pos.z - p.pos.z }) + Math.PI;
  swing.start(enemy.id, w.sim.time, { x: 0, y: 0 }, yaw);
  for (let i = 0; i < steps(3); i++) {
    step(w);
    const next = swing.frame(FIXED_DT, yaw, p.pos, (id) => rule(w.sim.actors, w.sim.physics, p, id), 0);
    yaw = next ?? yaw;
    out.push({ presence: presenceOf(enemy), alive: enemy.alive(), turned: next !== null });
  }
  expect(p.alive(), 'he lived through the film').toBe(true);
  return out;
}

/** The view turns while the enemy is still at least half visible, and in no frame from the first one in which it is not. */
function turnsOnlyWhileSeen(q: Frame[]): void {
  const gone = q.findIndex(hidden);
  expect(gone, 'it vanished within the film').toBeGreaterThan(0);
  expect(q.slice(0, gone).some((f) => f.turned), 'turned while it was seen').toBe(true);
  expect(q.slice(gone).filter((f) => f.turned), 'turned once it had vanished').toEqual([]);
}
const cameBack = (q: Frame[]): boolean => q.slice(q.findIndex(hidden)).some((f) => f.presence === 1);

/** The Ronin 4 m in front of him, nothing between them, vanishing for his step-strike. */
function roninFilm(rule: Rule): Frame[] {
  const w = setupReal(roninSpawns(), at(0, 0, -2), graveyard());
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack('step', w.ctx())).toBe(true);
  return film(w, w.ronin, rule);
}

describe('the attack swing and an enemy who vanishes', () => {
  it('the Hollow Ronin: it ends when he fades, though he is alive(), and does not go on when he is back', () => {
    const q = roninFilm(swingTarget);
    turnsOnlyWhileSeen(q);
    expect(q.some((f) => hidden(f) && f.alive), 'alive() while hidden').toBe(true);
    expect(cameBack(q), 'he came back').toBe(true);
  });
  it('control: by the old rule it turned toward him while he was hidden', () => {
    expect(roninFilm(oldRule).some((f) => hidden(f) && f.turned)).toBe(true);
  });
  it('a white: it ends when it vanishes, and does not go on when it is back', () => {
    const w = setupWhite([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    const q = film(w, w.phantoms[0], swingTarget);
    turnsOnlyWhileSeen(q);
    expect(cameBack(q), 'it came back').toBe(true);
  });
  it('a wisp: a target while it hovers in sight, none from the moment it dissolves', () => {
    const w = setupReal(roninSpawns(), at(0, 0, -2), graveyard());
    w.run(0.05);
    engage(w);
    step(w);
    expect(w.ronin.debugBeat(w.ctx())).toBe(true); // (the breath after his half-health beat raises a free one)
    const risen = (): WispActor | undefined => w.sim.actors.find((a): a is WispActor => a instanceof WispActor && presenceOf(a) === 1);
    const target = (a: Actor) => swingTarget(w.sim.actors, w.sim.physics, w.player, a.id);
    let wisp = risen();
    for (let i = 0; i < steps(8) && !(wisp && target(wisp)); i++) {
      step(w);
      wisp = risen();
    }
    if (!wisp) throw new Error('no wisp rose');
    expect(target(wisp), 'in sight before the hit').toEqual(wisp.pos); // (so what ends it below is the dissolve, not a wall)
    const ghost = wisp;
    expect(deliverHit(w.ctx(), ghost, makeHit(w.player, ghost, { kind: 'swipe', damage: 10, heavy: false, knockback: 0 })).applied).toBe(true);
    const q = film(w, ghost, swingTarget, () => ghost.currentSeq() === 'dissolve');
    expect(q.some(hidden), 'it faded away').toBe(true);
    expect(q.filter((f) => f.turned)).toEqual([]);
  });
});
