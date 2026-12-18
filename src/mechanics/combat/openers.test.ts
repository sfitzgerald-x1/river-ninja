// THE OPENERS (lead's ruling on the fair 12 m approach bench): a sprint slash that HITS links into light two inside the
// timed window with half the push (DEPTH.sprintChain / sprintKnockback); a slide cut that connects links the same way
// (DEPTH.slideChain); the first sword hit on a knocked-down enemy deals × DEPTH.downedBonus, once per knockdown.
// On the real player + motor against REAL blades (main's enemies: knockdown + push receivers).
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { terrainFromFn } from '../../core/terrain';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { COMBAT, KNOCKDOWN } from '../shared/tuning';
import { DEPTH } from './depth';
import { SLIDE_HIT, SPRINT_HIT } from './playerCombat';
import { makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const RUN: Action[] = ['forward', 'sprint'];
const O = { x: 0, z: 0 };
const flat = (l: Parameters<NonNullable<Parameters<typeof makeArena>[4]>>[0]) => {
  l.solids = [] as never;
  l.zones = [];
  l.rivers = [];
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
};
/** The player at the origin facing +Z, one real blade `dz` m ahead (facing him, unaware so it waits), HP topped up. */
const setup = (dz: number, hp = 40) => {
  const w = makeArena(real, { x: O.x, y: 0, z: O.z }, 0, [], flat);
  const n = createNinja({ id: 900, kind: 'ninja', pos: { x: O.x, y: 0, z: O.z + dz }, yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
  (n as unknown as { health: { hp: number; max: number } }).health.hp = hp;
  (n as unknown as { health: { hp: number; max: number } }).health.max = Math.max(hp, 40);
  w.sim.add(n);
  w.step(emptyInput(), 6);
  return { w, n };
};
const swipes = (w: Arena) => w.events('swipe') as { comboIndex: number; timed?: boolean; kind?: string; rhythm?: string }[];
const hitsOn = (w: Arena, id: number) => w.events('hit').filter((e) => e.targetId === id);

describe('THE OPENERS (real blades)', () => {
  useDepth(ALL_ON);

  it('the sprint slash pushes a real blade back (≥ 0.7 m) and, when it HITS, light two pressed in the window is TIMED combo step 2', () => {
    expect(DEPTH.sprintChain).toBe(true);
    expect(DEPTH.sprintKnockback).toBe(4.5);
    const { w, n } = setup(9, 999);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    let z0 = NaN;
    let k = 0;
    while (k++ < 40 && !hitsOn(w, n.id).length) w.step(w.input(RUN, [], ['attack']));
    const h = hitsOn(w, n.id)[0];
    expect(h).toMatchObject({ kind: SPRINT_HIT });
    z0 = n.pos.z;
    // the push: how far the blade travels from the hit until it comes to rest
    let zMax = z0;
    for (let i = 0; i < 40; i++) {
      w.step(w.input([]));
      zMax = Math.max(zMax, n.pos.z);
      if (w.events('swipeWindow').length && i < 30) break;
    }
    // the window opened: press light two in it
    expect(w.events('swipeWindow').length).toBe(1);
    w.step(w.input([], ['attack']));
    const sw = swipes(w).at(-1)!;
    expect(sw.comboIndex).toBe(1);
    expect(sw.timed).toBe(true);
    for (let i = 0; i < 40; i++) {
      w.step(w.input([]));
      zMax = Math.max(zMax, n.pos.z);
    }
    const push = zMax - z0;
    console.log(`[openers] sprint slash push on a real blade at knockback ${DEPTH.sprintKnockback}: ${push.toFixed(2)} m`);
    expect(push).toBeGreaterThanOrEqual(0.7);
  });

  it('a sprint slash that WHIFFS does not link: the next press is swipe 1, no swipeWindow', () => {
    const { w } = setup(40);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    const S = COMBAT.sprintAttack;
    w.step(w.input([]), stepAt(S.startup + S.active + S.recovery + 0.2));
    expect(w.events('swipeWindow').length).toBe(0);
    w.step(w.input([], ['attack']));
    expect(swipes(w).at(-1)!.comboIndex).toBe(0);
  });

  it('the slide cut knocks a real blade down and links: light two is combo step 2, and its first hit on the DOWNED blade is × 1.25 (once per knockdown)', () => {
    expect(DEPTH.slideChain).toBe(true);
    expect(DEPTH.downedBonus).toBe(1.25);
    const { w, n } = setup(15, 999);
    w.step(w.input(RUN), stepAt(1.0));
    w.step(w.input([...RUN, 'sneak'], ['sneak']));
    let k = 0;
    while ((w.m.mode !== 'slide' || w.m.modeTime < COMBAT.slideAttack.minSlideTime + 0.02) && k++ < 60) w.step(w.input(['forward', 'sneak']));
    w.clear();
    w.step(w.input(['forward', 'sneak'], ['attack']));
    k = 0;
    while (k++ < 40 && !hitsOn(w, n.id).length) w.step(w.input(['sneak']));
    expect(hitsOn(w, n.id)[0]).toMatchObject({ kind: SLIDE_HIT });
    // the blade goes down
    k = 0;
    while (k++ < 20 && n.view().anim !== 'knockdown') w.step(w.input([]));
    expect(n.view().anim).toBe('knockdown');
    // light two, pressed as its window opens (or at once if it already has)
    k = 0;
    while (k++ < 40 && !w.events('swipeWindow').length && w.kit.combat.phase() !== 'idle') w.step(w.input([]));
    w.step(w.input([], ['attack']));
    expect(swipes(w).at(-1)!.comboIndex).toBe(1);
    const before = hitsOn(w, n.id).length;
    k = 0;
    while (k++ < 40 && hitsOn(w, n.id).length === before) w.step(w.input([]));
    const h2 = hitsOn(w, n.id)[before];
    expect(n.view().anim === 'knockdown' || h2).toBeTruthy();
    const base = COMBAT.swipes[1].damage * (swipes(w).at(-1)!.timed ? DEPTH.timedDamageMul : 1);
    expect(h2.damage).toBeCloseTo(base * DEPTH.downedBonus, 5);
    // a second hit in the SAME knockdown: no bonus
    if (n.view().anim === 'knockdown') {
      w.step(w.input([], ['attack']));
      const b2 = hitsOn(w, n.id).length;
      k = 0;
      while (k++ < 40 && hitsOn(w, n.id).length === b2) w.step(w.input([]));
      const h3 = hitsOn(w, n.id)[b2];
      if (h3) {
        const sw3 = swipes(w).at(-1)!;
        const idx = sw3.comboIndex;
        const plain = COMBAT.swipes[idx].damage * (sw3.timed ? DEPTH.timedDamageMul : 1) * (sw3.rhythm === 'mash' ? (DEPTH as { mashDamageMul?: number }).mashDamageMul ?? 1 : 1);
        expect(h3.damage).toBeCloseTo(plain, 5);
      }
    }
    void KNOCKDOWN;
  });

  it('switches OFF (DEPTH_OFF values): no link after a hit, the full shared push', () => {
    Object.assign(DEPTH, { sprintChain: false, sprintKnockback: NaN, slideChain: false, downedBonus: 1 });
    const { w, n } = setup(9, 999);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    w.step(w.input([]), stepAt(1.0));
    expect(hitsOn(w, n.id)[0]).toMatchObject({ kind: SPRINT_HIT });
    expect(w.events('swipeWindow').length).toBe(0);
  });
});
