// A HELD LOCK LETS GO OF AN UNTARGETABLE TARGET (CharacterView.untargetable: a phantom phased out with no possible
// strike — alive, counted, back only by an ordinary marked arrival): the lock retargets to the best other lockable enemy
// in the same update, or drops; no new lock, switch or retarget ever lands on one. Real Player, real inputs; stub enemies
// whose view is switched to `untargetable` (the real phantom: phantomlock.test.ts).
import { describe, expect, it } from 'vitest';
import type { Action, Actor, CharacterView, InputState } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AT, dummy, makeArena, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALERT = { hp: 999, awareness: 'alert' as const };
const arena = (dummies: Parameters<typeof makeArena>[3]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies);
  w.settle();
  w.clear();
  return w;
};
/** The camera from behind the player, aimed at x on the z = 10 line. */
const look = (w: Arena, x: number, pressed: string[] = []): InputState => {
  const i = w.input([] as never, pressed as never);
  const c = chestOf(w.p);
  const dx = x - c.x;
  const dz = 10 - c.z;
  const l = Math.hypot(dx, dz);
  i.aimDir = { x: dx / l, y: 0, z: dz / l };
  i.cameraPos = { x: c.x - (dx / l) * 3, y: c.y + 0.4, z: c.z - (dz / l) * 3 };
  i.cameraYaw = Math.atan2(dx, dz);
  return i;
};
/** Make actor `id` untargetable while `flag.on`: its view's flag and its own `untargetableNow()` (as the phantom has). */
const switchable = (w: Arena, id: number) => {
  const a = w.sim.actors.find((q) => q.id === id) as Actor & { view(): CharacterView; untargetableNow?: () => boolean };
  const flag = { on: false };
  const v0 = a.view.bind(a);
  a.view = () => (flag.on ? { ...v0(), untargetable: true } : v0());
  a.untargetableNow = () => flag.on;
  return flag;
};
const lockId = (w: Arena) => (w.kit.combat as unknown as { lock: { target: Actor | null } }).lock.target?.id ?? null;

describe('a held lock lets go of an untargetable target', () => {
  it('(a) it turns untargetable: in the SAME update the lock retargets to the other lockable enemy (one lockOn event)', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(51, AT(-17, 9), ALERT)]);
    const u = switchable(w, 50);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
    w.clear();
    u.on = true;
    w.step(look(w, -20));
    expect(lockId(w)).toBe(51);
    expect(w.events('lockOn').map((e) => e.targetId)).toEqual([51]);
    w.step(look(w, -20), 30);
    expect(w.events('lockOn')).toHaveLength(1);
    expect(lockId(w)).toBe(51);
  });
  it('(a) with no other lockable enemy it drops in the same update: one lockOn { null }, the HUD lock point cleared', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT)]);
    const u = switchable(w, 50);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
    expect(w.kit.combat.hud().lockOn).not.toBeNull();
    w.clear();
    u.on = true;
    w.step(look(w, -20));
    expect(lockId(w)).toBeNull();
    expect(w.kit.combat.hud().lockOn).toBeNull();
    w.step(look(w, -20), 30);
    expect(w.events('lockOn').map((e) => e.targetId)).toEqual([null]);
    // back to targetable: Q locks it again
    u.on = false;
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
  });
  it('(e) Q never lands on an untargetable view: no new lock on it, no switch to it; Q still releases', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(51, AT(-14, 9), ALERT)]);
    const u = switchable(w, 50);
    u.on = true;
    // framed alone at the centre, untargetable: Q takes the other enemy or nothing — never #50
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).not.toBe(50);
    // lock #51, then frame the untargetable #50 dead centre: Q does not switch to it — it releases
    w.step(look(w, -14), 2);
    if (lockId(w) !== 51) w.step(look(w, -14, ['lock']));
    expect(lockId(w)).toBe(51);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBeNull();
    // with #50 targetable again, the same Q switches to it (the switch rule itself unchanged)
    u.on = false;
    w.step(look(w, -14, ['lock']));
    expect(lockId(w)).toBe(51);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
  });
  it('an enemy without the field (every non-phantom) is untouched: the lock holds for 2 s as before', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(51, AT(-17, 9), ALERT)]);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    w.clear();
    w.step(look(w, -20), 120);
    expect(lockId(w)).toBe(50);
    expect(w.events('lockOn')).toHaveLength(0);
  });
});

// SOL's REVIEW of #436 (four gaps, each pinned here: every one fails on e2e55919)
describe('untargetable is filtered BEFORE every choice (Sol, #436)', () => {
  useDepth({ throwAuto: true });
  const angle = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / ((Math.hypot(a.x, a.y, a.z) || 1) * (Math.hypot(b.x, b.y, b.z) || 1)))));
  const toward = (from: Vec3, to: Vec3) => ({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
  for (const weapon of ['shuriken', 'fire'] as const)
    it(`1. ${weapon}: the first-contact correction never re-picks a phased-out member standing in front of the valid enemy`, () => {
      const w = arena([dummy(50, AT(-20, 4), ALERT), dummy(51, AT(-20, 9), ALERT)]);
      if (weapon === 'fire') w.kit.combat.grantAbility!('fire');
      const u = switchable(w, 50);
      u.on = true;
      w.step(look(w, -20), 3);
      const n0 = w.events('throw').length;
      w.step(look(w, -20, [weapon === 'fire' ? 'ability2' : 'throw']));
      w.step(look(w, -20), 30);
      const th = w.events('throw').slice(n0).at(0) as { pos: Vec3; vel: Vec3 } | undefined;
      expect(th, 'a projectile left').toBeTruthy();
      const d51 = angle(th!.vel, toward(th!.pos, chestOf(w.ds.find((d) => d.id === 51)!)));
      const pick = (w.kit.combat as unknown as { wAim: Record<string, { T: Actor | null }> }).wAim[weapon].T;
      expect(pick?.id, 'the corrected pick').toBe(51);
      expect((d51 * 180) / Math.PI).toBeLessThan(8);
    });
  it('2. Q: a phased-out member at the screen centre never hides the next valid candidate — a fresh Q acquires it; a Q switch reaches it', () => {
    const w = arena([dummy(50, AT(-20, 9), ALERT), dummy(51, AT(-18.6, 9), ALERT), dummy(52, AT(-12, 9), ALERT)]);
    const u = switchable(w, 50);
    u.on = true;
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(51);
    // switching: locked on #52 far right; the camera centred on the flagged #50 with #51 beside it — Q switches to #51
    w.step(look(w, -20, ['lock'])); // (release)
    w.step(look(w, -12), 2);
    w.step(look(w, -12, ['lock']));
    expect(lockId(w)).toBe(52);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(51);
  });
  it('3. the assassination prompt: phasing out the nearer of two openings offers the second', () => {
    const w = arena([dummy(50, AT(-20, 1.8), { hp: 30, awareness: 'unaware', yaw: 0 }), dummy(51, AT(-19.2, 2.0), { hp: 30, awareness: 'unaware', yaw: 0 })]);
    w.step(w.input(['sneak' as Action]), 10);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    const u = switchable(w, 50);
    u.on = true;
    w.step(w.input(['sneak' as Action]));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input(['sneak' as Action], ['attack' as Action]));
    w.step(w.input(['sneak' as Action]), 60);
    expect(w.events('assassinate').map((e) => e.targetId)).toEqual([51]);
  });
  it('4. in HITSTUN (the Player runs tickClocks, not update) the held lock lets go of a target that turned untargetable', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(51, AT(-17, 9), ALERT)]);
    const u = switchable(w, 50);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'swipe', damage: 1, knockback: 4, heavy: true, poiseDamage: 50 }));
    w.step(look(w, -20));
    expect(w.m.mode).toBe('hurt');
    u.on = true;
    w.step(look(w, -20));
    expect(w.m.mode).toBe('hurt');
    expect(lockId(w)).toBe(51);
  });
});

// SOL's ROUND 2 on #436: ONE lock-eligibility rule for acquisition, the Q switch, the retarget AND its off-screen fallback —
// main's (alive, seen at or above PHANTOM.hittablePresence) plus `untargetable`; never `noBodyContact`
describe('one lock-eligibility rule (Sol, #436 round 2)', () => {
  /** Turn actor `id` bodyless (`noBodyContact`, as a vaulting bandit or the Ronin with his collision off) — still visible. */
  const bodyless = (w: Arena, id: number) => {
    (w.sim.actors.find((q) => q.id === id) as unknown as { noBodyContact: boolean }).noBodyContact = true;
  };
  it('the off-screen fallback applies the picker’s rule: a visible bodyless enemy is eligible to both (as on main), an untargetable one to neither', () => {
    // the held #50 ahead; #702 and #703 behind the camera (off-screen: the retarget falls back to the nearest eligible)
    const run = (flag702: 'bodyless' | 'untargetable') => {
      const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(702, AT(-20, -4), ALERT), dummy(703, AT(-20, -7), ALERT)]);
      const u50 = switchable(w, 50);
      if (flag702 === 'bodyless') bodyless(w, 702);
      else switchable(w, 702).on = true;
      w.step(look(w, -20), 2);
      w.step(look(w, -20, ['lock']));
      expect(lockId(w)).toBe(50);
      u50.on = true;
      w.step(look(w, -20));
      return lockId(w);
    };
    expect(run('bodyless')).toBe(702); // (nearer, visible: lockable, as main's fallback and its Q both take it)
    expect(run('untargetable')).toBe(703);
    // the same rule at the screen centre: Q framed on the bodyless #702 locks it
    const w = arena([dummy(702, AT(-20, 8), ALERT), dummy(703, AT(-16, 9), ALERT)]);
    bodyless(w, 702);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(702);
  });
  it('a visible enemy with its collision off (the Ronin’s lock window) is acquired by Q, switched to and kept', () => {
    const w = arena([dummy(50, AT(-20, 8), ALERT), dummy(51, AT(-14, 9), ALERT)]);
    bodyless(w, 50);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock']));
    expect(lockId(w)).toBe(50);
    w.step(look(w, -20), 60);
    expect(lockId(w)).toBe(50);
    w.step(look(w, -14, ['lock'])); // (switch to #51)
    expect(lockId(w)).toBe(51);
    w.step(look(w, -20), 2);
    w.step(look(w, -20, ['lock'])); // (and back to the bodyless #50)
    expect(lockId(w)).toBe(50);
  });
});
