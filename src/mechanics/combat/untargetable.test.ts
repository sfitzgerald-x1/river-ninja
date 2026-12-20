// A HELD LOCK LETS GO OF AN UNTARGETABLE TARGET (CharacterView.untargetable: a phantom phased out with no possible
// strike — alive, counted, back only by an ordinary marked arrival): the lock retargets to the best other lockable enemy
// in the same update, or drops; no new lock, switch or retarget ever lands on one. Real Player, real inputs; stub enemies
// whose view is switched to `untargetable` (the real phantom: phantomlock.test.ts).
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView, InputState } from '../../core/contract';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AT, dummy, makeArena } from './testing';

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
/** Make actor `id`'s view carry `untargetable` while `flag.on`. */
const switchable = (w: Arena, id: number) => {
  const a = w.sim.actors.find((q) => q.id === id) as Actor & { view(): CharacterView };
  const flag = { on: false };
  const v0 = a.view.bind(a);
  a.view = () => (flag.on ? { ...v0(), untargetable: true } : v0());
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
