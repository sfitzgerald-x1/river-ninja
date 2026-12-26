// E-FINISH: the fodder-kill reward on the blade — `finishable` while STAGGERED / KNOCKED DOWN / LAUNCHED (with the real
// kit's heavy stroke, slide attack and launcher), `wounded` at or below REWARD.streak.tier3FinishHpFrac, and the FINISHER hit: lethal
// whatever its health, the 'finished' pose (held, facing the attacker, no knockback), tokens released that tick.
import { describe, expect, it } from 'vitest';
import type { Action, HitKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { deliverHit, makeHit } from '../shared/damage';
import { KNOCKDOWN, NINJA, REWARD } from '../shared/tuning';
import { AT, makeArena } from '../combat/testing';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { createShogun } from '../boss';
import { stubShuriken } from '../shared/testing/stubs';
import type { EnemySpawn } from '../../core/contract';
import { createNinja, NinjaActor } from './index';
import { squadFor } from './squad';
import { TACTICS } from './tactics';
import { at, flatLevel, setup, setupReal, spawn } from './testkit';

const LOG = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.FINISH_LOG === '1';
const PI = Math.PI;
const HEAVY = 'heavy' as Action;
const FINISHER = 'finisher' as HitKind;
const view = (n: NinjaActor) => n.view() as ReturnType<NinjaActor['view']> & { finishable?: boolean; wounded?: boolean };

/** Track a blade's finishable window: its length, how much of it the blade stayed within `reach` m of the player. */
function window(step: () => void, n: NinjaActor, player: { pos: { x: number; y: number; z: number } }, maxSteps = 300, reach = 2.2, atClose?: () => void) {
  let open = 0;
  let inReach = 0;
  let started = false;
  let endedTick = -1;
  let lastAction = '';
  let maxDy = 0;
  const hitAt = { ...n.pos }; // (the window opens on the hit: where the blade was hit)
  let moved = 0;
  let distOpen = Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);
  let distClose = distOpen;
  for (let i = 0; i < maxSteps; i++) {
    step();
    const f = view(n).finishable === true;
    expect(f, `finishable flag = finishable() at tick ${i}`).toBe(n.finishable());
    if (f) {
      started = true;
      open++;
      lastAction = n.debug().action;
      const d = Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);
      if (d <= reach) inReach++;
      if (open === 1) distOpen = d;
      distClose = d;
      moved = Math.hypot(n.pos.x - hitAt.x, n.pos.z - hitAt.z);
      maxDy = Math.max(maxDy, n.pos.y - player.pos.y);
    } else if (started) {
      endedTick = i;
      // false on the very tick the state ended
      expect(['stagger', 'down', 'getUp', 'launched']).not.toContain(n.debug().action);
      atClose?.();
      break;
    }
  }
  return { ticks: open, seconds: open * FIXED_DT, inReach: inReach * FIXED_DT, endedTick, lastAction, maxDy, moved, distOpen, distClose };
}

/** E-FINISH.1: a finisher pressed on the tick the window CLOSED is an ordinary light hit with its stated damage. */
function lateFinisher(ctx: () => Parameters<typeof deliverHit>[0], n: NinjaActor, player: Parameters<typeof makeHit>[0], out: { r?: ReturnType<typeof deliverHit>; hp0?: number; hp1?: number }) {
  return () => {
    const back0 = TACTICS.backstep;
    (TACTICS as { backstep: boolean }).backstep = false; // (no dodge: the stated damage must land)
    try {
      out.hp0 = n.hp();
      out.r = deliverHit(ctx(), n, makeHit(player, n, { kind: FINISHER, damage: 10, knockback: 0 }));
      out.hp1 = n.hp();
    } finally {
      (TACTICS as { backstep: boolean }).backstep = back0;
    }
  };
}
const expectLight = (o: { r?: ReturnType<typeof deliverHit>; hp0?: number; hp1?: number }, n: NinjaActor) => {
  expect(o.r, 'a finisher was delivered on the closing tick').toBeDefined();
  expect(o.r!.killed).toBe(false);
  expect(n.alive()).toBe(true);
  expect(o.hp0! - o.hp1!).toBe(10);
};

describe('E-FINISH: finishable windows with the REAL kit', () => {
  const real = (o: PlayerOptions) => createPlayer(o);
  const blade = (w: ReturnType<typeof makeArena>) => {
    const n = createNinja(spawn(980, AT(-20, 1.6), 0), w.sim.physics.level, { shuriken: w.kit.shuriken }) as NinjaActor;
    (n as unknown as { health: { hp: number } }).health.hp = 9999;
    w.sim.add(n);
    w.settle();
    return n;
  };
  it('a real HEAVY stroke staggers it: finishable for NINJA.staggerTime, false the tick it ends', () => {
    const back0 = TACTICS.backstep;
    (TACTICS as { backstep: boolean }).backstep = false;
    try {
      const w = makeArena(real, AT(-20, 0), 0);
      const n = blade(w);
      w.step(w.input([], [HEAVY]));
      let k = 0;
      while (n.debug().action !== 'stagger' && k++ < 60) w.step(emptyInput());
      expect(n.debug().action).toBe('stagger');
      expect(view(n).finishable).toBe(true);
      const late: Parameters<typeof expectLight>[0] = {};
      const r = window(() => w.step(emptyInput()), n, w.p, 300, 2.2, lateFinisher(() => w.sim.context(emptyInput(), FIXED_DT), n, w.p, late));
      expectLight(late, n);
      if (LOG) console.log(`[finish] heavy stroke → stagger: finishable ${r.ticks + 1} ticks ${(r.seconds + FIXED_DT).toFixed(3)} s, within 2.2 m ${r.inReach.toFixed(3)} s; from the player ${r.distOpen.toFixed(2)} → ${r.distClose.toFixed(2)} m; moved ${r.moved.toFixed(2)} m from where it was hit`);
      expect(r.seconds + FIXED_DT).toBeCloseTo(NINJA.staggerTime, 1);
    } finally {
      (TACTICS as { backstep: boolean }).backstep = back0;
    }
  });
  it('a real SLIDE attack knocks it down: finishable through down + getUp (KNOCKDOWN), false the tick it is up', () => {
    const w = setupReal([spawn(981, at(30, 0, 30), 0)], at(0, 0, -20), flatLevel(), 0);
    const n = w.ninjas[0];
    w.run(0.2);
    const RUN: Action[] = ['forward', 'sprint'];
    w.run(1.0, scriptedInput(RUN));
    w.step(scriptedInput([...RUN, 'sneak'], ['sneak']));
    for (let i = 0; i < 60 && !(w.player.motor.mode === 'slide' && w.player.motor.modeTime >= 0.12); i++) w.step(scriptedInput(['forward', 'sneak']));
    n.pos = { x: w.player.pos.x, y: 0, z: w.player.pos.z + 2.4 };
    n.vel = { x: 0, y: 0, z: 0 };
    w.step(scriptedInput(['forward', 'sneak'], ['attack']));
    let k = 0;
    while (n.debug().action !== 'down' && k++ < 30) w.step(scriptedInput(['forward', 'sneak']));
    expect(n.debug().action).toBe('down');
    const late: Parameters<typeof expectLight>[0] = {};
    const r = window(() => w.step(emptyInput()), n, w.player, 300, 2.2, lateFinisher(() => w.ctx(), n, w.player, late));
    expectLight(late, n);
    if (LOG) console.log(`[finish] slide → knockdown: finishable ${r.ticks + 1} ticks ${(r.seconds + FIXED_DT).toFixed(3)} s, within 2.2 m ${r.inReach.toFixed(3)} s; from the player ${r.distOpen.toFixed(2)} → ${r.distClose.toFixed(2)} m; moved ${r.moved.toFixed(2)} m from where it was hit`);
    expect(r.seconds + FIXED_DT).toBeCloseTo(KNOCKDOWN.down + KNOCKDOWN.getUp, 1);
    expect(r.seconds).toBeGreaterThanOrEqual(0.8); // (the lead's floor for a knocked-down blade)
    expect(r.inReach).toBeGreaterThanOrEqual(0.8); // reachable from where the sweep was thrown, the whole time
  });
  it('a real LAUNCHER launches it: finishable while airborne and through its landing get-up', () => {
    const back0 = TACTICS.backstep;
    (TACTICS as { backstep: boolean }).backstep = false;
    try {
      const w = makeArena(real, AT(-20, 0), 0);
      const n = blade(w);
      n.yaw = Math.PI; // Face the player so the first light starts the combo, not a rear assassination.
      // two timed lights, then the heavy (the launcher)
      const step = (i = emptyInput()) => w.step(i);
      step(w.input([], ['attack']));
      step(w.input([], [], ['attack']));
      let k = 0;
      while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && k++ < 60) step();
      step();
      step(w.input([], ['attack']));
      step(w.input([], [], ['attack']));
      const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
      k = 0;
      while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && k++ < 60) step();
      step(w.input([], [HEAVY]));
      k = 0;
      while (n.debug().action !== 'launched' && k++ < 60) step();
      expect(n.debug().action).toBe('launched');
      const late: Parameters<typeof expectLight>[0] = {};
      const r = window(() => step(), n, w.p, 300, 2.2, lateFinisher(() => w.sim.context(emptyInput(), FIXED_DT), n, w.p, late));
      expectLight(late, n);
      if (LOG) console.log(`[finish] launcher → launched + landing get-up: finishable ${r.ticks + 1} ticks ${(r.seconds + FIXED_DT).toFixed(3)} s, within 2.2 m (horizontally) ${r.inReach.toFixed(3)} s, highest ${r.maxDy.toFixed(2)} m above his feet; from the player ${r.distOpen.toFixed(2)} → ${r.distClose.toFixed(2)} m; moved ${r.moved.toFixed(2)} m`);
      expect(r.seconds).toBeGreaterThan(0.5);
    } finally {
      (TACTICS as { backstep: boolean }).backstep = back0;
    }
  });
});


describe('E-FINISH: the finisher hit and the flags', () => {
  it('a finisher on a FULL-HEALTH knocked-down blade kills it: same death path (hit killed, kill credit), the finished pose held facing the attacker, tokens released that tick', () => {
    const w = setup([spawn(990, at(0, 0, 2), PI), spawn(991, at(3, 0, 4), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const n = w.ninjas[0];
    const sq = squadFor(w.sim.physics, 1);
    // it holds a melee token, then is knocked down at full health
    for (let i = 0; i < 300 && !sq.melee.has(n.id); i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
    }
    expect(sq.melee.has(n.id)).toBe(true);
    // (a leg cut leaves the token's release to the knockdown; re-grant it to test the finisher's own release)
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 0, knockback: 0 }));
    sq.melee.add(n.id);
    expect(n.debug().action).toBe('down');
    expect(n['health'].hp).toBe(n['health'].max);
    expect(view(n).finishable).toBe(true);
    const pos0 = { ...n.pos };
    const res = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: FINISHER, damage: 1, knockback: 6 }));
    expect(n.alive(), JSON.stringify(res)).toBe(false);
    expect(sq.melee.has(n.id) || sq.throwers.has(n.id) || sq.climbers.has(n.id) || sq.ringers.has(n.id), 'tokens released that tick').toBe(false);
    const hit = w.events('hit', (p) => p.targetId === n.id).at(-1)!;
    expect(hit.p.killed).toBe(true);
    expect(hit.p.attackerId).toBe(w.player.id);
    expect(view(n).finishable).toBe(false);
    let finishedFrames = 0;
    for (let i = 0; i < Math.round(1 / FIXED_DT); i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      if ((n.view().anim as string) === 'finished') finishedFrames++;
      expect(Math.hypot(n.pos.x - pos0.x, n.pos.z - pos0.z), 'held in place').toBeLessThan(0.02);
    }
    if (LOG) console.log(`[finish] finished pose ${finishedFrames} frames, then ${n.view().anim}`);
    expect(finishedFrames).toBeGreaterThanOrEqual(Math.round(REWARD.finisher.duration / FIXED_DT) - 2);
    expect(finishedFrames).toBeLessThanOrEqual(Math.round(REWARD.finisher.duration / FIXED_DT) + 1);
    expect(n.view().anim).toBe('dead');
    // facing its executioner (who stands at the origin, south of it)
    const toward = Math.atan2(w.player.pos.x - n.pos.x, w.player.pos.z - n.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(n.yaw - toward), Math.cos(n.yaw - toward)))).toBeLessThan(0.05);
  });
  it('finishable is false while unaware / idle / hurt / attacking, lurking or rising, and dead; wounded follows REWARD.streak.tier3FinishHpFrac', () => {
    const w = setup([spawn(992, at(0, 0, 3), PI), spawn(993, at(8, 0, 8), PI, { groupId: 9, ambush: { at: at(8, 0, 6), radius: 3 } })], at(0, 0, -20), flatLevel());
    w.run(0.1);
    const [n, lurker] = w.ninjas;
    expect(view(n).finishable).toBe(false);
    expect(view(lurker).finishable).toBe(false);
    // a light hit (hurt): not finishable
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(n.debug().action).toBe('hurt');
    expect(view(n).finishable).toBe(false);
    // wounded at or below half health
    n['health'].hp = Math.floor(n['health'].max * REWARD.streak.tier3FinishHpFrac) + 1;
    expect(view(n).wounded).toBe(false);
    n['health'].hp = Math.floor(n['health'].max * REWARD.streak.tier3FinishHpFrac);
    expect(view(n).wounded).toBe(true);
    // a lurker struck with a heavy hit springs and rises: never finishable while rising
    deliverHit(w.ctx(), lurker, makeHit(w.player, lurker, { kind: 'heavy' as HitKind, damage: 1, knockback: 0, heavy: true }));
    for (let i = 0; i < 40; i++) {
      w.step(emptyInput());
      if (lurker.ambushPhase() === 'rise') expect(view(lurker).finishable).toBe(false);
    }
    // dead: never
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    expect(view(n).finishable).toBe(false);
    expect(view(n).wounded).toBe(false);
  });
});

describe('E-FINISH.1 (review): only the LIVING PLAYER finishes, only a finishable (or tier-3 wounded) blade; any other finisher is an ordinary light hit', () => {
  const T3 = (h: ReturnType<typeof makeHit>) => ({ ...h, finisherTier3: true }) as ReturnType<typeof makeHit>;
  const matrix = ['standing', 'windup', 'dodge (back-step)', 'hidden lurker', 'rising lurker', 'escort standing', 'non-player attacker (downed)', 'no attacker (downed)'] as const;
  for (const mode of matrix) {
    it(`invalid: ${mode} → an ordinary light hit with the stated damage, no kill`, () => {
      const ambush = mode.includes('lurker') ? { at: at(0, 0, 0), radius: 7 } : undefined;
      const w = setup([spawn(9911, at(0, 0, 2), PI, { ambush }), spawn(9912, at(5, 0, 4), PI, { ambush })], at(0, 0, -25), flatLevel());
      w.run(0.06);
      const [n, m] = w.ninjas;
      if (mode === 'escort standing') {
        w.sim.add(createShogun({ id: 9913, kind: 'shogun', pos: at(8, 0, 2), yaw: 0, groupId: n.groupId } as EnemySpawn, w.sim.level, { shuriken: stubShuriken }));
        w.step(emptyInput());
      }
      if (mode === 'rising lurker') {
        w.player.pos = at(0, 0, -2);
        w.step(emptyInput());
        expect(n.ambushPhase()).toBe('rise');
      }
      if (mode === 'standing' || mode === 'windup' || mode === 'dodge (back-step)' || mode === 'escort standing') n.notice(w.ctx(), w.player.pos, 'group');
      if (mode === 'windup') {
        w.player.pos = at(0, 0, 0);
        for (let i = 0; i < 240 && n.debug().action !== 'windup'; i++) {
          w.player.health.invuln = 5;
          w.step(emptyInput());
        }
        expect(n.debug().action).toBe('windup');
      }
      if (mode === 'dodge (back-step)') {
        n['action'] = 'backstep';
        n['actionT'] = 0;
      }
      if (mode.includes('downed')) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 0, knockback: 0 }));
      const hp0 = n.hp();
      const hit = makeHit(mode === 'non-player attacker (downed)' ? m : w.player, n, { kind: FINISHER, damage: 7, knockback: 0 });
      if (mode === 'no attacker (downed)') delete (hit as Partial<typeof hit>).attackerId;
      const back0 = TACTICS.backstep;
      (TACTICS as { backstep: boolean }).backstep = false;
      let r: ReturnType<typeof deliverHit>;
      try {
        r = n.receiveHit(hit, w.ctx());
      } finally {
        (TACTICS as { backstep: boolean }).backstep = back0;
      }
      if (LOG) console.log(`[finish.1] ${mode}: ${JSON.stringify(r)} hp ${hp0} → ${n.hp()}`);
      expect(r.killed).toBe(false);
      expect(n.alive()).toBe(true);
      // the stated damage, as an ordinary light hit (a lurker's / riser's hit springs it as any hit would)
      expect(hp0 - n.hp()).toBe(7);
    });
  }
  it('valid: a downed blade struck by the living player dies, with ONE kill credited to the player', () => {
    const w = setup([spawn(9921, at(0, 0, 2), PI), spawn(9922, at(5, 0, 4), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 0, knockback: 0 }));
    const hit = makeHit(w.player, n, { kind: FINISHER, damage: 1, knockback: 0 });
    const r = deliverHit(w.ctx(), n, hit);
    const again = deliverHit(w.ctx(), n, hit);
    expect(r.killed).toBe(true);
    expect(again.killed).toBe(false);
    expect(w.events('hit', (p) => p.killed === true && p.targetId === n.id).map((e) => e.p.attackerId)).toEqual([w.player.id]);
  });
  it('the streak\'s tier-3 marker: kills a WOUNDED standing blade, not a full-health one, not a lurker', () => {
    const w = setup([spawn(9931, at(0, 0, 2), PI), spawn(9932, at(-3, 0, 2), PI), spawn(9933, at(8, 0, 8), PI, { groupId: 9, ambush: { at: at(8, 0, 6), radius: 3 } })], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const [wounded, full, lurker] = w.ninjas;
    for (const n of [wounded, full]) n.notice(w.ctx(), w.player.pos, 'group');
    wounded['health'].hp = Math.floor(wounded['health'].max * REWARD.streak.tier3FinishHpFrac);
    lurker['health'].hp = Math.floor(lurker['health'].max * REWARD.streak.tier3FinishHpFrac);
    expect(wounded.finishable()).toBe(false);
    const fin = (n: NinjaActor) => n.receiveHit(T3(makeHit(w.player, n, { kind: FINISHER, damage: 5, knockback: 0 })), w.ctx());
    expect(fin(wounded).killed).toBe(true);
    const back0 = TACTICS.backstep;
    (TACTICS as { backstep: boolean }).backstep = false;
    try {
      const hp0 = full.hp();
      expect(fin(full).killed).toBe(false);
      expect(hp0 - full.hp()).toBe(5);
      const hp1 = lurker.hp();
      expect(fin(lurker).killed).toBe(false);
      expect(lurker.alive()).toBe(true);
      expect(hp1 - lurker.hp()).toBe(5);
    } finally {
      (TACTICS as { backstep: boolean }).backstep = back0;
    }
  });
  it('a blade finished in the AIR holds the finished pose where it was struck (no fall, no drift) from the hit tick, then drops', () => {
    const w = setup([spawn(9941, at(0, 0, 2), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 }), launch: 6 } as ReturnType<typeof makeHit>);
    w.run(0.25);
    expect(n.debug().action).toBe('launched');
    const p = { ...n.pos };
    expect(p.y).toBeGreaterThan(0.2);
    const r = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: FINISHER, damage: 1, knockback: 6 }));
    expect(r.killed).toBe(true);
    expect(n.view().anim as string).toBe('finished'); // on the hit tick
    let frames = 0;
    for (let i = 0; i < 90; i++) {
      w.step(emptyInput());
      if ((n.view().anim as string) !== 'finished') break;
      frames++;
      expect(n.pos.y).toBe(p.y);
      expect(Math.hypot(n.pos.x - p.x, n.pos.z - p.z)).toBe(0);
    }
    if (LOG) console.log(`[finish.1] airborne hold: ${frames} frames at y ${p.y.toFixed(3)} m`);
    expect(frames).toBeGreaterThanOrEqual(Math.round(REWARD.finisher.duration / FIXED_DT) - 2);
    w.run(1.5);
    expect(n.pos.y).toBeLessThan(0.05); // then it drops and lies as any corpse
  });
});

describe('E-FINISH.2: HitResultEx.executed — only an EXECUTION; through the real deliverHit', () => {
  const back = <T>(fn: () => T): T => {
    const b0 = TACTICS.backstep;
    (TACTICS as { backstep: boolean }).backstep = false;
    try {
      return fn();
    } finally {
      (TACTICS as { backstep: boolean }).backstep = b0;
    }
  };
  const lastHit = (w: ReturnType<typeof setup>, id: number) => w.events('hit', (p) => p.targetId === id).at(-1)!.p;
  it('a valid finisher (the living player, a downed blade): executed, event kind finisher, killed', () => {
    const w = setup([spawn(9961, at(0, 0, 2), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 0, knockback: 0 }));
    const r = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: FINISHER, damage: 1, knockback: 0 }));
    expect(r.executed).toBe(true);
    expect(r.killed).toBe(true);
    expect(lastHit(w, n.id).kind).toBe('finisher');
  });
  it('the closing-tick finisher (the knockdown just ended): no executed, event kind swipe, the stated damage', () => {
    const w = setup([spawn(9962, at(0, 0, 2), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 0, knockback: 0 }));
    for (let i = 0; i < 300 && n.finishable(); i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
    }
    expect(n.finishable()).toBe(false);
    const hp0 = n.hp();
    const r = back(() => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: FINISHER, damage: 10, knockback: 0 })));
    expect(r.executed).toBeUndefined();
    expect(r.killed).toBe(false);
    expect(hp0 - n.hp()).toBe(10);
    expect(lastHit(w, n.id).kind).toBe('swipe');
  });
  it('a degraded finisher whose stated damage exceeds the remaining health: killed, NO executed, event kind swipe', () => {
    const w = setup([spawn(9963, at(0, 0, 2), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    n['health'].hp = 3;
    expect(n.finishable()).toBe(false);
    const r = back(() => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: FINISHER, damage: 10, knockback: 0 })));
    expect(r.killed).toBe(true);
    expect(r.executed).toBeUndefined();
    expect(lastHit(w, n.id).kind).toBe('swipe');
    expect(lastHit(w, n.id).killed).toBe(true);
  });
  it('a degraded finisher on a living blade is an ORDINARY swipe at the receiver: not heavy — no stagger', () => {
    const w = setup([spawn(9964, at(0, 0, 2), PI)], at(0, 0, -25), flatLevel());
    w.run(0.06);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const r = back(() => deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: FINISHER, damage: 3, knockback: 0 }), heavy: true }));
    expect(r.executed).toBeUndefined();
    expect(r.staggered ?? false).toBe(false);
    expect(n.debug().action).not.toBe('stagger');
    expect(n.alive()).toBe(true);
  });
});
