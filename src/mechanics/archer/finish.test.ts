// A-FINISH: the archer is FODDER — `finishable` while STAGGERED / KNOCKED DOWN / LAUNCHED (opened with the REAL kit's
// heavy stroke, slide attack and launcher), `wounded` at or below REWARD.streak.tier3FinishHpFrac, and the FINISHER hit:
// lethal only from the LIVING PLAYER on a finishable archer (or tier-3 on a wounded one) → executed, the 'finished' pose
// held 0.6 s where it was struck; any other finisher is an ordinary non-heavy swipe with its stated damage.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type Action, type HitInfo, type HitKind } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { AT, makeArena } from '../combat/testing';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { KNOCKDOWN, NINJA, REWARD } from '../shared/tuning';
import { ArcherActor, createArcher } from './archer';
import { arena, archerSpawn, at, bladeSpawn } from './testkit';

const HEAVY = 'heavy' as Action;
const FINISHER = 'finisher' as HitKind;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const view = (a: ArcherActor) => a.view() as ReturnType<ArcherActor['view']> & { finishable?: boolean; wounded?: boolean };
const react = (a: ArcherActor) => e(a).react as string;

/** Count the finishable window from now: ticks open, and the state it closed from. */
function window(step: () => void, a: ArcherActor, max = 400) {
  let open = 0;
  let started = false;
  const states = new Set<string>();
  for (let i = 0; i < max; i++) {
    step();
    const f = view(a).finishable === true;
    expect(f, `the view's flag = finishable() at tick ${i}`).toBe(a.finishable());
    if (f) {
      started = true;
      open++;
      states.add(react(a));
    } else if (started) break;
  }
  return { ticks: open, states: [...states] };
}

describe('A-FINISH: finishable windows with the REAL kit', () => {
  const real = (o: PlayerOptions) => createPlayer(o);
  const archer = (w: ReturnType<typeof makeArena>) => {
    const a = createArcher(archerSpawn(990, AT(-20, 1.6), Math.PI), w.sim.physics.level, { shuriken: w.kit.shuriken }) as ArcherActor;
    e(a).health.hp = 9999;
    e(a).health.max = 9999;
    w.sim.add(a);
    w.settle();
    return a;
  };
  const rows: string[] = [];
  it('a real HEAVY stroke staggers it: finishable for its stagger', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const a = archer(w);
    w.step(w.input([], [HEAVY]));
    let k = 0;
    while (react(a) !== 'stagger' && k++ < 60) w.step(emptyInput());
    expect(react(a)).toBe('stagger');
    expect(view(a).finishable).toBe(true);
    const r = window(() => w.step(emptyInput()), a);
    rows.push(`heavy stroke → ${r.states.join(' → ')}: ${r.ticks + 1} ticks`);
    console.log(`A-FINISH ${rows[rows.length - 1]}`);
    expect(r.ticks + 1).toBeGreaterThan(10);
  });
  it('a real SLIDE attack knocks it down: finishable through down + getUp (KNOCKDOWN)', () => {
    const w = arena([archerSpawn(991, at(30, 0, 30), 0)], at(0, 0, -20));
    const a = w.archers[0];
    e(a).health.hp = 9999;
    e(a).health.max = 9999;
    w.run(0.2);
    const RUN: Action[] = ['forward', 'sprint'];
    w.run(1.0, scriptedInput(RUN));
    w.step(scriptedInput([...RUN, 'sneak'], ['sneak']));
    const pm = e(w.player).motor;
    for (let i = 0; i < 60 && !(pm.mode === 'slide' && pm.modeTime >= 0.12); i++) w.step(scriptedInput(['forward', 'sneak']));
    a.pos = { x: w.player.pos.x, y: 0, z: w.player.pos.z + 2.4 };
    e(a).vel = { x: 0, y: 0, z: 0 };
    w.step(scriptedInput(['forward', 'sneak'], ['attack']));
    let k = 0;
    while (react(a) !== 'down' && k++ < 30) w.step(scriptedInput(['forward', 'sneak']));
    expect(react(a)).toBe('down');
    const r = window(() => w.step(emptyInput()), a);
    rows.push(`slide attack → ${r.states.join(' → ')}: ${r.ticks + 1} ticks (KNOCKDOWN ${Math.round((KNOCKDOWN.down + KNOCKDOWN.getUp) / dt)})`);
    console.log(`A-FINISH ${rows[rows.length - 1]}`);
    expect((r.ticks + 1) * dt).toBeCloseTo(KNOCKDOWN.down + KNOCKDOWN.getUp, 1);
  });
  it('a real LAUNCHER launches it: finishable while airborne and through its landing get-up', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const a = archer(w);
    const step = (i = emptyInput()) => w.step(i);
    step(w.input([], ['attack']));
    step(w.input([], [], ['attack']));
    let k = 0;
    while (!w.log.some((x) => (x[0] as string) === 'swipeWindow') && k++ < 60) step();
    step();
    step(w.input([], ['attack']));
    step(w.input([], [], ['attack']));
    const seen = w.log.filter((x) => (x[0] as string) === 'swipeWindow').length;
    k = 0;
    while (w.log.filter((x) => (x[0] as string) === 'swipeWindow').length === seen && k++ < 60) step();
    step(w.input([], [HEAVY]));
    k = 0;
    while (react(a) !== 'launched' && k++ < 60) step();
    expect(react(a)).toBe('launched');
    const r = window(() => step(), a);
    rows.push(`launcher → ${r.states.join(' → ')}: ${r.ticks + 1} ticks`);
    console.log(`A-FINISH ${rows[rows.length - 1]}`);
    expect(r.ticks + 1).toBeGreaterThan(30);
  });
});

describe('A-FINISH: the finisher hit', () => {
  const setup = () => {
    const w = arena([archerSpawn(992, at(0, 0, 2), Math.PI), bladeSpawn(993, at(4, 0, 2), Math.PI)], at(0, 0, 0));
    w.run(0.1);
    return { w, a: w.archers[0] };
  };
  it('the living player\'s finisher on a FULL-HEALTH knocked-down archer: executed, killed, the finished pose held 0.6 s facing him, where it was struck', () => {
    const { w, a } = setup();
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'legSweep' as HitKind, damage: 0, knockback: 0 }));
    expect(react(a)).toBe('down');
    expect(a.finishable()).toBe(true);
    const hp0 = a.hp();
    expect(hp0).toBe(e(a).health.max);
    const at0 = { ...a.pos };
    const res = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: FINISHER, damage: 1, knockback: 6 }));
    expect(res.applied).toBe(true);
    expect(res.killed).toBe(true);
    expect((res as { executed?: boolean }).executed).toBe(true);
    expect(a.alive()).toBe(false);
    expect(w.events('hit', (p) => p.targetId === a.id && p.kind === 'finisher').length).toBe(1);
    let held = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      if (a.view().anim === ('finished' as never)) held++;
      expect(a.pos).toEqual(at0);
    }
    w.step();
    expect(a.view().anim).not.toBe('finished');
    console.log(`A-FINISH executed: held the finished pose ${held + 1} ticks (REWARD.finisher.duration ${REWARD.finisher.duration} s)`);
    expect(held).toBeGreaterThanOrEqual(Math.round(REWARD.finisher.duration / dt) - 2);
    const yawTo = Math.atan2(w.player.pos.x - a.pos.x, w.player.pos.z - a.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(a.yaw - yawTo), Math.cos(a.yaw - yawTo)))).toBeLessThan(1e-6);
  });

  for (const mode of ['standing (not finishable)', 'non-player attacker (downed)', 'dead player (downed)'] as const)
    it(`invalid: ${mode} → an ordinary non-heavy swipe with the stated damage, no executed`, () => {
      const { w, a } = setup();
      e(a).health.hp = 20;
      if (mode.includes('downed')) deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'legSweep' as HitKind, damage: 0, knockback: 0 }));
      const hp0 = a.hp();
      const by = mode === 'non-player attacker (downed)' ? w.blades[0] : w.player;
      if (mode === 'dead player (downed)') {
        e(w.player).health.damage(99);
        e(w.player).die(w.ctx());
        expect(w.player.alive()).toBe(false);
      }
      const r = deliverHit(w.ctx(), a, makeHit(by, a, { kind: FINISHER, damage: 7, knockback: 0 }));
      expect((r as { executed?: boolean }).executed).toBeUndefined();
      expect(a.alive()).toBe(true);
      expect(hp0 - a.hp()).toBe(7);
      const ev = w.events('hit', (p) => p.targetId === a.id).at(-1)!;
      expect(ev.p.kind).toBe('swipe');
      expect(ev.p.heavy).toBeFalsy();
    });

  it('a degraded finisher that kills is still not executed', () => {
    const { w, a } = setup();
    e(a).health.hp = 3;
    const r = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: FINISHER, damage: 7, knockback: 0 }));
    expect(r.killed).toBe(true);
    expect((r as { executed?: boolean }).executed).toBeUndefined();
    w.step();
    expect(a.view().anim).not.toBe('finished');
  });

  it("the streak's tier-3 marker: kills a WOUNDED standing archer, not a full-health one; wounded follows REWARD.streak.tier3FinishHpFrac", () => {
    const { w, a } = setup();
    const T3 = (h: HitInfo) => ({ ...h, finisherTier3: true }) as HitInfo;
    const max = e(a).health.max as number;
    expect(view(a).wounded).toBe(false);
    const full = a.receiveHit(T3(makeHit(w.player, a, { kind: FINISHER, damage: 5, knockback: 0 })), w.ctx());
    expect((full as { executed?: boolean }).executed).toBeUndefined();
    expect(a.alive()).toBe(true);
    e(a).health.hp = Math.floor(max * REWARD.streak.tier3FinishHpFrac);
    expect(a.wounded()).toBe(true);
    expect(view(a).wounded).toBe(true);
    expect(a.finishable()).toBe(false);
    const r = a.receiveHit(T3(makeHit(w.player, a, { kind: FINISHER, damage: 5, knockback: 0 })), w.ctx());
    expect((r as { executed?: boolean }).executed).toBe(true);
    expect(a.alive()).toBe(false);
  });

  it('finishable is false while unaware / idle / hurt / drawing, and when dead', () => {
    const { w, a } = setup();
    expect(a.finishable()).toBe(false);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(react(a)).toBe('hurt');
    expect(a.finishable()).toBe(false);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 999, knockback: 0 }));
    expect(a.finishable()).toBe(false);
    expect(view(a).finishable).toBe(false);
    void NINJA;
  });
});

describe('A-FINISH.1: an executed archer\'s arrow in flight is cut; an ordinary death keeps it flying', () => {
  // the reviewer's probe: the archer looses at the player, then is executed before the arrow lands
  const fire = () => {
    const w = arena([archerSpawn(994, at(0, 0, 20), Math.PI)], at(0, 0, 0));
    const a = w.archers[0];
    w.run(0.1);
    w.alertAll();
    let k = 0;
    while (!e(a).arrowProj && k++ < 600) w.step();
    expect(e(a).arrowProj, 'an arrow in flight').toBeTruthy();
    return { w, a, proj: e(a).arrowProj as { alive(): boolean } };
  };
  it('executed with its arrow in the air: the arrow is cut on the hit, no arrow hit on the player afterwards', () => {
    const { w, a, proj } = fire();
    e(a).react = 'down'; // finishable (a knocked-down archer)
    const hp0 = w.player.hp();
    const r = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: FINISHER, damage: 1, knockback: 0 }));
    expect((r as { executed?: boolean }).executed).toBe(true);
    expect(proj.alive()).toBe(false);
    w.run(2);
    expect(w.arrowHits().length).toBe(0);
    expect(w.player.hp()).toBe(hp0);
  });
  it('an ORDINARY death with its arrow in the air: the arrow flies on (unchanged)', () => {
    const { w, a, proj } = fire();
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 999, knockback: 0 }));
    expect(a.alive()).toBe(false);
    expect(proj.alive()).toBe(true);
  });
});
