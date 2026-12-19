// LOCKED POWERS (user: the controls show powers not yet obtained "so someone doesnt try them and get confused"): a press
// of X / R / F before that power is unlocked emits GameEvents.abilityLocked { id } — once per press edge, in any state;
// an UNLOCKED power refused for any other reason emits nothing. Driven through scriptedInput only (touch presses arrive
// through the same InputState fields).
import { describe, expect, it } from 'vitest';
import type { AbilityId, Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { AT, makeArena, stepAt } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const KEY: Record<AbilityId, Action> = { berserk: 'ability1' as Action, fire: 'ability2' as Action, phase: 'ability3' as Action };
const IDS: AbilityId[] = ['berserk', 'fire', 'phase'];
const arena = (grant: AbilityId[] = []) => {
  const w = makeArena(real, AT(-20, 0), 0, []);
  w.settle();
  for (const id of grant) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
const locked = (w: Arena) => w.events('abilityLocked' as never).map((e) => (e as { id: AbilityId }).id);
const hurt = (w: Arena, damage: number) =>
  deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'swipe', damage, knockback: 4, heavy: true, poiseDamage: 50 }));

describe('LOCKED POWERS: abilityLocked once per press of a power not yet won', () => {
  for (const id of IDS) {
    it(`${id}: a tap → one event; a 2 s hold → one (none on the release); ten rapid taps → ten`, () => {
      const w = arena();
      w.step(w.input([], [KEY[id]]));
      w.step(emptyInput(), 5);
      expect(locked(w)).toEqual([id]);
      w.clear();
      w.step(w.input([KEY[id]], [KEY[id]]));
      w.step(w.input([KEY[id]]), stepAt(2));
      w.step(w.input([], [], [KEY[id]]));
      w.step(emptyInput(), 5);
      expect(locked(w)).toEqual([id]);
      w.clear();
      for (let k = 0; k < 10; k++) {
        w.step(w.input([], [KEY[id]]));
        w.step(emptyInput(), 2);
      }
      expect(locked(w)).toEqual(Array(10).fill(id));
      // (the stick held for Phase's step press: the same)
      if (id === 'phase') {
        w.clear();
        w.step(w.input(['forward' as Action], [KEY[id]]));
        w.step(emptyInput(), 3);
        expect(locked(w)).toEqual(['phase']);
      }
    });
  }
  it('only the locked power emits: with Fire won, X and F emit, R does not', () => {
    const w = arena(['fire']);
    for (const id of IDS) {
      w.step(w.input([], [KEY[id]]));
      w.step(emptyInput(), 40);
    }
    expect(locked(w)).toEqual(['berserk', 'phase']);
  });
  it('an UNLOCKED power refused by cooldown, charges or state emits nothing', () => {
    const w = arena(IDS);
    // Berserk active, then on cooldown
    w.step(w.input([], [KEY.berserk]));
    w.step(emptyInput(), 3);
    w.step(w.input([], [KEY.berserk]));
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration) + 3);
    w.step(w.input([], [KEY.berserk]));
    // Fire: every charge spent, then pressed again (and inside the gap between casts)
    for (let k = 0; k < ABILITY.fire.charges + 2; k++) {
      w.step(w.input([], [KEY.fire]));
      w.step(emptyInput(), 2);
    }
    // Phase: the invisibility spent, then pressed again
    w.step(w.input([], [KEY.phase]));
    w.step(emptyInput(), 3);
    w.step(w.input([], [KEY.phase]));
    w.step(emptyInput(), 3);
    expect(locked(w)).toEqual([]);
  });
  it('in any state a locked press emits once: mid-swing, hurt (hitstun), dead', () => {
    // mid-swing
    const a = arena();
    a.step(a.input([], ['attack']));
    a.step(emptyInput(), 2);
    a.step(a.input([], [KEY.fire]));
    a.step(emptyInput(), 30);
    expect(locked(a)).toEqual(['fire']);
    // hurt: the Player sits combat out (tickClocks only)
    const b = arena();
    hurt(b, 1);
    b.step();
    expect(b.m.mode).toBe('hurt');
    b.step(b.input([], [KEY.berserk]));
    b.step(emptyInput(), 3);
    expect(locked(b)).toEqual(['berserk']);
    // dead
    const c = arena();
    hurt(c, 999);
    c.step(emptyInput(), 3);
    expect(c.m.mode).toBe('dead');
    c.step(c.input([], [KEY.phase]));
    c.step(emptyInput(), 3);
    expect(locked(c)).toEqual(['phase']);
  });
  it('v2: Phase in the AIR — a locked F (stick held) emits once; won, air steps (allowed or refused by the air limit) emit nothing', () => {
    for (const won of [false, true]) {
      const w = arena(won ? IDS : []);
      w.step(w.input(['jump' as Action], ['jump' as Action]));
      w.step(w.input(['jump' as Action]), 6);
      expect(w.m.grounded, `won ${won}`).toBe(false);
      for (let k = 0; k < 4; k++) {
        w.step(w.input(['forward' as Action], [KEY.phase]));
        w.step(w.input(['forward' as Action]), 2);
      }
      expect(locked(w), `won ${won}`).toEqual(won ? [] : ['phase', 'phase', 'phase', 'phase']);
    }
  });
  it('v2: Fire HOLD-TO-CHARGE — a locked R held 2 s through a swing (the press buffered mid-combo) emits once, at the press', () => {
    const w = arena();
    w.step(w.input([], ['attack']));
    w.step(emptyInput(), 2);
    w.step(w.input([KEY.fire], [KEY.fire]));
    const at = w.events('abilityLocked' as never).length;
    expect(at).toBe(1);
    w.step(w.input([KEY.fire]), stepAt(2));
    w.step(w.input([], [], [KEY.fire]));
    w.step(emptyInput(), 10);
    expect(locked(w)).toEqual(['fire']);
  });
  it('with every power won the event never fires', () => {
    const w = arena(IDS);
    for (let k = 0; k < 40; k++) {
      w.step(w.input([], [KEY[IDS[k % 3]], 'attack']));
      w.step(emptyInput(), 7);
    }
    expect(locked(w)).toEqual([]);
  });
});
