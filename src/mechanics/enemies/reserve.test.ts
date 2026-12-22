// A RESERVE (EnemySpawn.reserve, the palace's upper ward): at the alarm the two of a squad farthest from him hold their posts,
// facing him, until the others are dead, he comes within 4 m of one, he strikes at one, or the seconds have passed. THE REAL PLAYER.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { makeHit } from '../shared/damage';
import type { NinjaActor } from './index';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const PI = Math.PI, DT = 1 / 60;
const FIRST = [7101, 7102], SECOND = [7103, 7104];
const R = { hold: 2, joinAfter: 25 };
/** Two at z 8 and two at z 18, all facing −Z, where he stands: the two at z 18 are the farthest. */
const squad = (reserve: EnemySpawn['reserve'] | null = R): EnemySpawn[] =>
  ([[7101, -2, 8], [7102, 2, 8], [7103, -5, 18], [7104, 5, 18]] as const).map(([id, x, z]) => spawn(id, at(x, 0, z), PI, { groupId: 71, ...(reserve ? { reserve } : {}) }));
const build = (sp = squad(), player: Vec3 = at(0, 0, 0)) => setupReal(sp, player, flatLevel([]), 0) as unknown as World;
const N = (w: World, id: number) => w.ninjas.find((n) => n.id === id)! as NinjaActor;
const step = (w: World, n = 1, each?: () => void) => {
  for (let i = 0; i < n; i++) {
    w.player.health.hp = w.player.health.max;
    w.step(scriptedInput());
    each?.();
  }
};
const put = (w: World, p: Vec3) => { const b = (w.player as unknown as { body: { pos: Vec3 } }).body; Object.assign(b.pos, p); };
const strikes = (w: World, ids: number[]) => w.events('enemyTelegraph', (p) => ids.includes(p.enemyId as number)).length;
const blow = (w: World, n: NinjaActor, damage: number, kind: 'swipe' | 'shuriken' = 'swipe') => n.receiveHit(makeHit(w.player as never, n, { kind, damage, knockback: 0 }), w.ctx());
/** Steps until both of the second pair hold back, and past their start at noticing him (the triggers are judged from then on). */
const alarm = (w: World) => {
  for (let i = 0; i < 300 && !SECOND.every((id) => N(w, id).reserveState() === 'holding'); i++) step(w);
  step(w, 45);
  for (const id of SECOND) expect(N(w, id).reserveState(), `${id}`).toBe('holding');
};
const joined = (w: World) => SECOND.filter((id) => N(w, id).alive()).map((id) => N(w, id).reserveState());

const held = (w: World) => [...(w.ninjas[0] as unknown as { squad: { reserve: { held: Set<number> } | null } }).squad.reserve!.held].sort();

describe('a squad\'s reserve', () => {
  it('is the two farthest from him at the alarm, whichever side he comes from', () => {
    for (const [z, want] of [[0, SECOND], [26, FIRST]] as const) {
      const w = build(squad(), at(0, 0, z));
      step(w, 5);
      N(w, 7101).notice(w.ctx(), w.player.pos, 'boss');
      expect(held(w), `he is at z ${z}`).toEqual([...want]);
    }
  });
  it('is never one he has just struck, nor one within 4 m of him: then fewer hold back', () => {
    const w = build(squad(), at(0, 0, -30));
    step(w, 5);
    blow(w, N(w, 7104), 1, 'shuriken');
    expect(held(w).includes(7104)).toBe(false);
    expect(held(w).length).toBe(2);
    step(w, 60);
    expect(N(w, 7104).reserveState()).toBe(null);
    expect(N(w, 7103).reserveState()).toBe('holding');
    const near = ([[7101, 1, 2], [7102, -1, 2], [7103, 0, 3.5], [7104, 0, 15]] as const).map(([id, x, z]) => spawn(id, at(x, 0, z), PI, { groupId: 71, reserve: R }));
    const v = build(near, at(0, 0, 0));
    step(v, 1);
    N(v, 7101).notice(v.ctx(), at(0, 0, 0), 'boss');
    expect(held(v)).toEqual([7104]);
  });
  it('holds its posts facing him and starts nothing while the first two fight; at 25 s both join on one step', () => {
    const w = build();
    alarm(w);
    const since = Math.min(...[...FIRST, ...SECOND].map((id) => w.awarenessOf(id).find((e) => e.level === 'alert')!.time));
    let t = NaN, one = 0;
    for (let i = 0; i < 30 * 60 && Number.isNaN(t); i++) {
      step(w);
      const s = joined(w);
      if (s[0] !== s[1]) one++;
      if (s.every((x) => x === 'joined')) t = w.sim.time;
      else for (const id of SECOND) {
        const n = N(w, id);
        expect(distXZ(n.pos, n.spawnPos), `${id} at its post`).toBeLessThan(0.5);
        const to = Math.atan2(w.player.pos.x - n.pos.x, w.player.pos.z - n.pos.z);
        if (i > 60) expect(Math.abs(Math.atan2(Math.sin(n.yaw - to), Math.cos(n.yaw - to))), 'faces him').toBeLessThan(0.35);
        expect(strikes(w, SECOND)).toBe(0);
      }
    }
    expect(one, 'steps on which only one had joined').toBe(0);
    expect(strikes(w, FIRST), 'the first two fight').toBeGreaterThan(0);
    expect(Math.abs(t - since - 25)).toBeLessThan(0.1);
    step(w, 600);
    expect(strikes(w, SECOND), 'then they fight').toBeGreaterThan(0);
  });
  it('two attack while two live: when one falls, the nearer waiting one takes his place, and only he', () => {
    const w = build();
    alarm(w);
    put(w, at(3, 0, 0)); // (nearer to 7104 than to 7103)
    blow(w, N(w, 7101), 999);
    step(w, 2);
    expect(joined(w)).toEqual(['holding', null]);
    step(w, 60);
    expect(joined(w)).toEqual(['holding', null]);
    blow(w, N(w, 7102), 999);
    step(w, 2);
    expect(joined(w)).toEqual([null, null]);
  });
  it('never more than two attack or close in until he brings the others in or the seconds are over', () => {
    const w = build();
    alarm(w);
    let fell = 0;
    for (let i = 0; i < 20 * 60; i++) {
      step(w);
      if (i === 300 || i === 600) { const n = w.ninjas.find((q) => q.alive() && q.reserveState() === null)!; blow(w, n, 999); fell++; continue; }
      const live = w.ninjas.filter((n) => n.alive()), out = live.filter((n) => n.reserveState() !== 'holding');
      if (out.some((n) => n.reserveState() === 'joined')) throw new Error('he brought them in');
      expect(out.length, `step ${i}, ${live.length} living`).toBeLessThanOrEqual(2);
      if (i % 60 === 30) expect(out.length).toBe(2);
      for (const n of live) if (n.reserveState() === 'holding') expect(distXZ(n.pos, n.spawnPos)).toBeLessThan(0.5);
    }
    expect(fell).toBe(2);
    expect(w.ninjas.filter((n) => n.alive()).length).toBe(2);
  });
  it('joins when he is within 4 m of either; 4.6 m is not', () => {
    for (const [z, want] of [[13.4, 'holding'], [14.2, 'joined']] as const) {
      const w = build();
      alarm(w);
      put(w, at(5, 0, z));
      step(w, 2);
      expect(joined(w), `z ${z}`).toEqual([want, want]);
    }
  });
  it('joins, both, when he hits one, and when his blow kills one from afar or from behind', () => {
    for (const damage of [1, 999]) for (const kind of ['swipe', 'shuriken'] as const) {
      const w = build();
      alarm(w);
      blow(w, N(w, 7103), damage, kind);
      step(w, 2);
      expect(joined(w).every((s) => s === 'joined'), `${kind} ${damage}: ${joined(w)}`).toBe(true);
    }
  });
  it('a hit after the alarm and before the shout has reached it counts too; one from an alarm that is over does not', () => {
    for (const kind of ['swipe', 'shuriken'] as const) for (const damage of [1, 999]) {
      const w = build(squad(), at(0, 0, -30));
      step(w, 5);
      N(w, 7101).notice(w.ctx(), at(0, 0, 0), 'boss');
      expect(held(w)).toEqual(SECOND);
      expect(N(w, 7103).awareness(), 'nobody has told it').toBe('unaware');
      blow(w, N(w, 7103), damage, kind);
      for (let i = 0; i < 120 && N(w, 7104).awareness() !== 'alert'; i++) step(w);
      step(w, 45);
      expect(joined(w).every((q) => q === 'joined'), `${kind} ${damage}: ${joined(w)}`).toBe(true);
    }
    const v = build();
    alarm(v);
    v.player.respawn(at(0, 0, -58), v.ctx());
    for (let i = 0; i < 1200 && !v.ninjas.every((n) => n.awareness() === 'unaware' && distXZ(n.pos, n.spawnPos) < 0.5); i++) step(v);
    blow(v, N(v, 7103), 999);
    step(v, 10);
    put(v, at(0, 0, 0));
    for (let i = 0; i < 600 && N(v, 7104).awareness() !== 'alert'; i++) step(v);
    step(v, 45);
    expect(joined(v), 'three left: one holds back').toEqual(['holding']);
  });
  it('a shuriken that strikes within 2 m of one counts as a blow; 3 m away it does not', () => {
    for (const [x, want] of [[6.5, 'joined'], [8.4, 'holding']] as const) {
      const w = build();
      alarm(w);
      w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: 990001, pos: at(0, 1.4, 0), vel: at(0, 0, 30), kind: 'shuriken' } as never);
      w.sim.events.emit('projectileImpact', { projectileId: 990001, pos: at(x, 1, 18), onEntity: false } as never);
      step(w, 3);
      expect(joined(w), `x ${x}`).toEqual([want, want]);
    }
  });
  it('unaware it can be assassinated; holding back it cannot', () => {
    const w = build(squad(), at(5, 0, 19.2));
    const n = N(w, 7104);
    (w.player as unknown as { body: { yaw: number } }).body.yaw = PI;
    for (let i = 0; i < 20; i++) w.step(scriptedInput(['sneak']));
    expect(n.awareness()).toBe('unaware');
    expect(n.canBeAssassinatedBy(w.player as never), 'behind it, sneaking').toBe(true);
    n.notice(w.ctx(), at(0, 0, 0), 'group');
    expect(n.awareness()).toBe('alert');
    expect(n.canBeAssassinatedBy(w.player as never)).toBe(false);
  });
  it('the first two let him go: it goes home with them, and the seconds start afresh at the next alarm', () => {
    const w = build();
    alarm(w);
    step(w, 15 * 60);
    expect(joined(w)).toEqual(['holding', 'holding']);
    put(w, at(0, 0, -58));
    for (let i = 0; i < 60 * 60 && !w.ninjas.every((n) => n.awareness() === 'unaware'); i++) step(w);
    for (const n of w.ninjas) expect(n.awareness()).toBe('unaware');
    expect(strikes(w, SECOND)).toBe(0);
    step(w, 15 * 60);
    put(w, at(0, 0, 0));
    alarm(w);
    step(w, 20 * 60);
    expect(joined(w), '20 s into the second alarm').toEqual(['holding', 'holding']);
    step(w, 6 * 60);
    expect(joined(w)).toEqual(['joined', 'joined']);
  });
  it('out of its sight while the others fight him, it stays on its guard; a fallen one\'s place is taken all the same', () => {
    const w = build();
    alarm(w);
    for (let i = 0; i < 13 * 60; i++) { // (with the 8 s below still inside the 25)
      put(w, at(0, 0, -9)); // (27 m from the waiting two: beyond an alert red's sight)
      step(w);
      for (const id of SECOND) expect(['alert', 'searching'], `${id} at ${(i / 60).toFixed(1)} s`).toContain(N(w, id).awareness());
    }
    expect(SECOND.some((id) => N(w, id).awareness() === 'searching'), 'one lost sight of him').toBe(true);
    for (const id of SECOND) expect(N(w, id).canBeAssassinatedBy(w.player as never)).toBe(false);
    blow(w, N(w, 7101), 999);
    step(w, 8 * 60);
    expect(SECOND.filter((id) => distXZ(N(w, id).pos, N(w, id).spawnPos) > 3).length, 'one came').toBe(1);
  });
  it('goes home on the step after the first two gave him up, not on its own clock', () => {
    const w = build();
    alarm(w);
    step(w, 5 * 60);
    put(w, at(0, 0, -58));
    step(w, 30);
    expect(joined(w), 'still on its guard half a second after he is gone').toEqual(['holding', 'holding']);
    for (const id of FIRST) (N(w, id) as unknown as { becomeUnaware(c: unknown): void }).becomeUnaware(w.ctx());
    step(w, 2);
    for (const id of SECOND) expect(N(w, id).awareness(), `${id}`).toBe('unaware');
    // … but one that notices him before the first two have is on its guard, not sent home
    const v = build(squad(), at(0, 0, -40));
    step(v, 30);
    for (const id of SECOND) {
      N(v, id).notice(v.ctx(), at(0, 0, 0), 'boss');
      (N(v, id) as unknown as { shoutIn: number | null }).shoutIn = null; // (its shout would wake the first two)
    }
    step(v, 60); // (its start at noticing him comes first)
    expect(FIRST.map((id) => N(v, id).awareness())).toEqual(['unaware', 'unaware']);
    expect(joined(v)).toEqual(['holding', 'holding']);
  });
  it('a run loaded or resumed in the middle of the fight: neither starts at once nor waits for ever', () => {
    const w = build();
    alarm(w);
    step(w, 20 * 60);
    w.player.respawn(at(0, 0, 0), w.ctx());
    step(w, 2);
    alarm(w);
    step(w, 20 * 60);
    expect(joined(w), 'resumed: its own 25 s').toEqual(['holding', 'holding']);
    step(w, 6 * 60);
    expect(joined(w)).toEqual(['joined', 'joined']);
    // loaded with the first two saved as dead: they are ordinary guards until they notice him, then they fight
    const v = build(squad().filter((s) => SECOND.includes(s.id)), at(0, 0, -30));
    step(v, 120);
    for (const id of SECOND) expect(N(v, id).awareness()).toBe('unaware');
    put(v, at(0, 0, 8));
    for (let i = 0; i < 300 && !SECOND.every((id) => N(v, id).awareness() === 'alert'); i++) step(v);
    expect(joined(v), 'neither holds back').toEqual([null, null]);
    step(v, 600);
    expect(strikes(v, SECOND)).toBeGreaterThan(0);
  });
  it('at least two always attack: of three living one holds back, of two none', () => {
    for (const [ids, want] of [[[7101, 7103, 7104], 1], [[7103, 7104], 0], [[7101], 0]] as const) {
      const w = build(squad().filter((q) => (ids as readonly number[]).includes(q.id)));
      step(w, 5);
      N(w, ids[0]).notice(w.ctx(), at(0, 0, 0), 'boss');
      expect(held(w).length, `${ids.length} living`).toBe(want);
      if (want) expect(w.ninjas.filter((n) => !held(w).includes(n.id)).length).toBe(2);
    }
  });
  it('a group of two fights as today, step for step', () => {
    const run = (sp: EnemySpawn[]) => {
      const w = build(sp), out: string[] = [];
      for (let i = 0; i < 20 / DT; i++) {
        step(w);
        out.push(w.ninjas.map((n) => `${n.pos.x},${n.pos.y},${n.pos.z},${n.yaw},${n.awareness()},${n.debug().action},${n.debug().role}`).join('|'));
      }
      return out;
    };
    const two = (r: EnemySpawn['reserve'] | null) => squad(r).filter((q) => FIRST.includes(q.id));
    const a = run(two(null)), b = run(two(R)), c = run(squad(null)), d = run(squad({ hold: 0, joinAfter: 25 }));
    expect(b.findIndex((q, i) => q !== a[i]), 'two left').toBe(-1);
    expect(d.findIndex((q, i) => q !== c[i]), 'none holds back').toBe(-1);
  });
});
