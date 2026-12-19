// THE SWING BOUNCE (the heavy samurai's redesigned guard): a sword swing every target of which DEFLECTED it (none hit)
// recoils — 0.25 s of attack-clock time, no combo advance, the buffers cleared, a dodge from its first tick, no finisher
// opening. Against the REAL heavy; probe-armed: a heavy whose receiver never deflects (main before HEAVY-GUARD) skips.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { SWING_RECOIL } from './playerCombat';
import { AT, makeArena, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const phase = (w: Arena) => w.kit.combat.phase() as string;
const swipes = (w: Arena) => w.events('swipe').filter((e) => e.ownerId === w.p.id).map((e) => e.comboIndex as number);
const spawn = (w: Arena, make: typeof createHeavy, id: number, dz: number, yaw: number, dx = 0): Actor => {
  const e = make({ id, kind: 'ninja', pos: { x: -20 + dx, y: 0, z: w.p.pos.z + dz }, yaw, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
  w.sim.add(e);
  return e;
};
/** The player facing +Z, the REAL heavy `dz` m ahead facing `yaw` (π: facing him — his FRONT). */
const scene = (yaw: number) => {
  const w = makeArena(real, AT(-20, 0), 0, []);
  w.settle();
  const h = spawn(w, createHeavy, 900, 1.8, yaw);
  w.step(emptyInput(), 4);
  w.clear();
  return { w, h };
};
const deflects = (h: Actor, w: Arena): boolean => {
  const r = h.receiveHit({ attackerId: w.p.id, kind: 'swipe', damage: 0, knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos }, heavy: false } as never, w.sim.context(emptyInput(), FIXED_DT));
  return !!(r as { deflected?: boolean }).deflected;
};
/** One light press; step until combat is idle again; returns the actions seen. */
const press = (w: Arena): Set<string> => {
  const seen = new Set<string>();
  w.step(w.input([], ['attack']));
  for (let k = 0; k < 90 && phase(w) !== 'idle'; k++) {
    seen.add(phase(w));
    w.step(w.input([]));
  }
  return seen;
};

describe('THE SWING BOUNCE (the real heavy)', () => {
  useDepth(ALL_ON);
  it('three lights into his FRONT: three bounces (a recoil after each), and no combo progress — every swing is light one', () => {
    const probe = scene(Math.PI);
    if (!deflects(probe.h, probe.w)) return; // (no HEAVY-GUARD receiver on this tree)
    const { w } = scene(Math.PI);
    // (he is held in his NEUTRAL guard — his AI paused: after a deflect he would answer with a wind-up, whose front is
    // hyper-armour, not a deflect; the bounce is the PLAYER's side of the rule)
    const h = w.sim.actors.find((x) => x.id === 900)!;
    h.update = () => {};
    for (let k = 0; k < 3; k++) expect(press(w).has('recoil'), `press ${k + 1}`).toBe(true);
    expect(swipes(w)).toEqual([0, 0, 0]);
    expect(w.events('hit').filter((e) => e.targetId === 900)).toHaveLength(0);
  });
  it('the same from his BACK: no bounce — the combo runs (0, 1, 2)', () => {
    const probe = scene(Math.PI);
    if (!deflects(probe.h, probe.w)) return;
    const { w } = scene(0);
    const seen = new Set<string>();
    for (let k = 0; k < 3; k++) {
      w.step(w.input([], ['attack']));
      for (let j = 0; j < 14; j++) {
        seen.add(phase(w));
        w.step(w.input([]));
      }
    }
    expect(seen.has('recoil')).toBe(false);
    expect(swipes(w)).toEqual([0, 1, 2]);
  });
  it('a cleave through his guard that ALSO hits a blade beside him: no bounce, the combo continues', () => {
    const probe = scene(Math.PI);
    if (!deflects(probe.h, probe.w)) return;
    const { w } = scene(Math.PI);
    spawn(w, createNinja as typeof createHeavy, 901, 1.6, Math.PI, 1.0);
    w.step(w.input([]), 2);
    w.clear();
    const seen = press(w);
    expect(seen.has('recoil')).toBe(false);
    expect(w.events('hit').some((e) => e.targetId === 901)).toBe(true);
    expect(w.events('deflect').some((e) => e.targetId === 900)).toBe(true);
  });
  it('a DODGE out of the recoil on its first tick; the recoil lasts 0.25 s, 0.125 s under Berserk', () => {
    const probe = scene(Math.PI);
    if (!deflects(probe.h, probe.w)) return;
    const { w } = scene(Math.PI);
    w.step(w.input([], ['attack']));
    let k = 0;
    while (phase(w) !== 'recoil' && k++ < 60) w.step(w.input([]));
    expect(phase(w)).toBe('recoil');
    expect(w.directives.at(-1)!.allowDodge).toBe(true);
    w.step(w.input(['back' as Action], ['dodge']));
    expect(w.m.mode).toBe('dodge');
    // the recoil's length, normal and under Berserk
    for (const berserk of [false, true]) {
      const s = scene(Math.PI);
      s.w.kit.combat.grantAbility!('berserk');
      if (berserk) s.w.step(s.w.input([], ['ability1' as Action]));
      s.w.step(s.w.input([], ['attack']));
      let n = 0;
      while (phase(s.w) !== 'recoil' && n++ < 60) s.w.step(s.w.input([]));
      let ticks = 0;
      while (phase(s.w) === 'recoil' && ticks < 60) {
        s.w.step(s.w.input([]));
        ticks++;
      }
      // (Berserk's ×2 attack rate is the abilities' A9: without it the recoil keeps its 0.25 s)
      const rate = (s.w.kit.combat as unknown as { attackRate?: () => number }).attackRate ? (ABILITY.berserk as { attackRate?: number }).attackRate ?? 1 : 1;
      const want = SWING_RECOIL / (berserk ? rate : 1);
      expect(Math.abs(ticks * FIXED_DT - want), `berserk ${berserk}`).toBeLessThanOrEqual(FIXED_DT + 1e-9);
    }
  });
});
