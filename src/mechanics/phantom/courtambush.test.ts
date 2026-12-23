// A FORTRESS COURT'S SECOND BEAT (EnemySpawn.ambush.armAfter / .leash — the contract's comments, sentence by sentence):
// the white assassins' road trigger is dead while any authored member of the listed groups lives, and the group is tied to
// its court's rectangle instead of to distances from its trigger and its posts.
import { afterEach, describe, expect, it } from 'vitest';
import { AWAY_S, BarredGates, LIFT_CLEAR_S, OUT_S, REALERT_S, STALL_ALERT_S } from '../../core/barredGates';
import type { EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { createNinja } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { stubShuriken } from '../shared/testing/stubs';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup as rawSetup, setupReal, solid, spawn, TESTKIT } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type W = ReturnType<typeof rawSetup>;
/** A world whose player ENTERS: outside the court on the first step (where a group first sees him is where he resumed),
 *  then at `playerAt`. */
const setup: typeof rawSetup = (spawns, playerAt, level, yaw = 0) => {
  const w = rawSetup(spawns, at(0, 0, -58), level, yaw);
  w.step();
  Object.assign((w.player as unknown as { pos: object }).pos, playerAt);
  return w;
};

const REDS = 13;
const WHITES = 14;
/** The court: x −40…40, z −10…10 (as wide as the drill yard: its ends are over 30 m from a post at the other end). */
const COURT = box3(-40, -1, -10, 40, 4, 10);
type Amb = NonNullable<EnemySpawn['ambush']>;
const white = (id: number, x: number, z: number, amb: Partial<Amb> = {}, group = WHITES): EnemySpawn => spawn(id, at(x, 0, z), 0, 'phantom', { groupId: group, ambush: { at: at(0, 0, 0), radius: 14, ...amb } });
const trio = (amb: Partial<Amb> = {}) => [white(141, -4, 6, amb), white(142, 0, 7, amb), white(143, 4, 6, amb)];
/** A red facing away, far enough not to see him. */
const red = (id: number, x = 0, z = 50, group = REDS): EnemySpawn => spawn(id, at(x, 0, z), 0, 'blade', { groupId: group });
const court = (spawns: EnemySpawn[], authored = spawns, over: Partial<Level> = {}): Level => {
  const l = { ...flatLevel(), ...over };
  l.spawns = { ...l.spawns, enemies: authored };
  return l;
};
const put = (w: W, x: number, z: number, y = 0) => Object.assign((w.player as B).pos, { x, y, z });
const fill = (w: W) => ((w.player as B).health.hp = 5);
const cues = (w: W, g = WHITES) => w.events('ambush', (p) => p.groupId === g).length;
const by = (w: W, id: number) => w.enemies.find((e) => e.id === id) as B;
const kill = (w: W, id: number) => deliverHit(w.ctx(), by(w, id), makeHit(w.player, by(w, id), { kind: 'swipe', damage: 999, knockback: 0 }));
const awake = (w: W) => (w.phantoms as B[]).filter((p) => p.groupId === WHITES && !p.dead && p.awareness() !== 'unaware').length;
const inside = (b: Box3, p: { x: number; z: number }) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
afterEach(() => void (TESTKIT.activation = false));

describe('ambush.armAfter: the road trigger waits for the squad before it', () => {
  const armed = { armAfter: [REDS] };

  it.each([false, true])('a living red holds the trigger with him standing in it; the step after the LAST red dies it springs, with no new crossing (activation %s)', (activation) => {
    TESTKIT.activation = activation;
    const s = [...trio(armed), red(131), red(132, 6)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(3);
    expect(cues(w)).toBe(0);
    kill(w, 131);
    w.run(1);
    expect(cues(w)).toBe(0);
    kill(w, 132);
    w.step();
    expect(cues(w)).toBe(1);
    expect(awake(w)).toBe(3);
  });

  it('clear with him OUTSIDE the trigger: nothing rises until he walks in', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -20), court(s));
    w.run(0.2);
    kill(w, 131);
    w.run(1);
    expect(cues(w)).toBe(0);
    put(w, 0, -5);
    w.step();
    expect(cues(w)).toBe(1);
  });

  it('EVERY listed group must be clear', () => {
    const s = [...trio({ armAfter: [REDS, 15] }), red(131), red(151, 5, 50, 15)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    kill(w, 131);
    w.run(0.5);
    expect(cues(w)).toBe(0);
    kill(w, 151);
    w.step();
    expect(cues(w)).toBe(1);
  });

  it('a red far outside the court still blocks; so does a hidden one, and one phased out (no body, HP left)', () => {
    const ghost = spawn(133, at(20, 0, 50), 0, 'phantom', { groupId: REDS });
    const hidden = white(134, 30, 50, { at: at(30, 0, 50), radius: 2 }, REDS);
    const s = [...trio(armed), red(131, 50, 55), hidden, ghost];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.5);
    kill(w, 134);
    kill(w, 133);
    w.run(0.5);
    expect(cues(w)).toBe(0); // the far red
    const v = setup(s, at(0, 0, -5), court(s));
    v.run(0.5);
    kill(v, 131);
    kill(v, 133);
    v.run(0.5);
    expect(cues(v)).toBe(0); // the hidden one
    const u = setup(s, at(0, 0, -5), court(s));
    u.run(0.5);
    kill(u, 131);
    kill(u, 134);
    Object.assign(by(u, 133), { presence: 0, seq: 'limbo' });
    expect(by(u, 133).alive()).toBe(false);
    u.step();
    expect(by(u, 133).hp()).toBeGreaterThan(0);
    expect(cues(u)).toBe(0); // the phased-out one
  });

  it('a red retired, gone, or never spawned (a restored save) does not block', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    expect(cues(w)).toBe(0);
    by(w, 131).retire(w.ctx());
    w.step();
    expect(cues(w)).toBe(1);
    const v = setup(s, at(0, 0, -5), court(s));
    v.run(0.2);
    by(v, 131).gone = () => true;
    v.run(2 * FIXED_DT);
    expect(cues(v)).toBe(1);
    const u = setup(trio(armed), at(0, 0, -5), court(s)); // authored, not in the sim
    u.step();
    expect(cues(u)).toBe(1);
  });

  it('a runtime reinforcement of the listed group does not count', () => {
    const s = [...trio(armed), red(131)];
    const w = setup([...s, red(10_001, 10)], at(0, 0, -5), court(s, s));
    w.run(0.2);
    kill(w, 131);
    w.step();
    expect(by(w, 10_001).alive()).toBe(true);
    expect(cues(w)).toBe(1);
  });

  it('an ASSASSINATED red counts as dead', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    const r = by(w, 131);
    deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(r.hp()).toBe(0);
    w.step();
    expect(cues(w)).toBe(1);
  });

  it('only the ROAD is gated: a hit still wakes the group with the red alive, and a found one is still found', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    const a = by(w, 141);
    a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 0, knockback: 0 }), w.ctx());
    w.step();
    expect(cues(w)).toBe(1);
    expect(awake(w)).toBe(3);
    const v = setup(s, at(-4, 0, 4.5), court(s)); // 1.5 m from 141
    v.run(0.5);
    expect(by(v, 141).found).toBe(true);
    expect(cues(v)).toBe(0);
    by(v, 131).retire(v.ctx()); // (not by his blade: his hit on another would make the found one join)
    v.step();
    expect(cues(v)).toBe(1);
    expect(by(v, 141).awareness()).toBe('unaware'); // found: passive while he stays by it
    expect(awake(v)).toBe(2);
  });

  it('a shrine respawn recomputes it from the roster: a red put back holds the trigger again, no arming is kept', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    kill(w, 131);
    w.run(1);
    expect(cues(w)).toBe(1);
    w.sim.actors.splice(w.sim.actors.indexOf(by(w, 131)), 1);
    w.sim.add(createNinja(red(131), w.sim.level, { shuriken: stubShuriken }));
    put(w, 0, -30);
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, -30) });
    w.run(1);
    expect(awake(w)).toBe(0);
    put(w, 0, -5);
    w.run(1);
    expect(cues(w)).toBe(1); // still the first cue only
    const fresh = w.sim.actors.find((a) => a.id === 131 && a.alive())!;
    deliverHit(w.ctx(), fresh, makeHit(w.player, fresh, { kind: 'swipe', damage: 999, knockback: 0 }));
    w.step();
    expect(cues(w)).toBe(2);
  });

  it('without a leash the ordinary resume rule applies: respawned INSIDE the trigger, he must leave it (radius + 1 m) before the last red’s death can spring it', () => {
    const s = [...trio(armed), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, -5) });
    w.run(0.2);
    kill(w, 131);
    w.run(2);
    expect(cues(w)).toBe(0);
    put(w, 0, -15.5);
    w.run(0.1);
    put(w, 0, -5);
    w.step();
    expect(cues(w)).toBe(1);
  });

  it('a PURSUING group waits too, and takes the slot once clear', () => {
    const amb = { ...armed, pursue: true, pursuePath: 'road' };
    const s = [...trio(amb), red(131)];
    const w = setup(s, at(0, 0, -5), court(s, s, { paths: [{ id: 'road', points: [at(0, 0, -50), at(0, 0, 50)], width: 3 }] as B }));
    w.run(1);
    expect(cues(w)).toBe(0);
    kill(w, 131);
    w.step();
    expect(cues(w)).toBe(1);
    w.step();
    expect((w.phantoms as B[]).some((p) => p.pursuingNow)).toBe(true);
  });
});

describe('ambush.leash: the court’s rectangle in place of the distances', () => {
  const tied = { leash: COURT };
  const spring = (amb: Partial<Amb> = tied, s = trio(amb)) => {
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(1);
    expect(cues(w)).toBe(1);
    return w;
  };

  it('inside the box at 38 m from the trigger (past both distance leashes) they stay on him and strike; without the box they let go', () => {
    const w = spring();
    for (let x = 0; x > -38; x -= 9 * FIXED_DT) (fill(w), put(w, x, -8), w.step()); // (he runs there: a jump would read as a respawn)
    let least = 3;
    w.run(12, undefined, () => {
      fill(w);
      put(w, -38, -8); // (their cuts would push him over the edge)
      least = Math.min(least, awake(w));
    });
    const strikes = w.events('swipe', (p) => (w.phantoms as B[]).some((a) => a.id === p.ownerId) && inside(box3(-40, 0, -10, -30, 0, 10), p.pos as B)).length;
    console.log(`[court] 38 m from the trigger: ${strikes} strikes in 12 s, least awake ${least}`);
    expect(least).toBe(3);
    expect(strikes).toBeGreaterThanOrEqual(3);
    const v = spring({});
    put(v, -38, -8);
    v.run(PHANTOM_AI.ambushLetGo + 0.1);
    expect(awake(v)).toBe(0);
  });

  it('outside the box, 12 m from the trigger: they let go after 1 s without a break, not before; home and hidden', () => {
    const w = spring();
    put(w, 0, -12);
    const t0 = w.sim.time;
    let t = -1;
    for (let i = 0; i < 180 && t < 0; i++) {
      fill(w);
      w.step();
      if (!awake(w)) t = w.sim.time - t0;
    }
    console.log(`[court] let go ${t.toFixed(3)} s after he left the box`);
    expect(t).toBeGreaterThanOrEqual(1);
    expect(t).toBeLessThanOrEqual(1 + 2 * FIXED_DT + 1e-9);
    for (const p of w.phantoms as B[]) expect(Math.hypot(p.pos.x - p.post.x, p.pos.z - p.post.z)).toBeLessThan(0.05);
  });

  it('one step back inside restarts the second', () => {
    const w = spring();
    for (let k = 0; k < 4; k++) {
      put(w, 0, -12);
      w.run(0.9, undefined, () => void fill(w));
      put(w, 0, -9);
      w.step();
    }
    expect(awake(w)).toBe(3);
  });

  it('the edge is inside, and height is ignored', () => {
    const w = spring();
    put(w, 0, COURT.min.z);
    w.run(2, undefined, () => (fill(w), put(w, 0, COURT.min.z)));
    expect(awake(w)).toBe(3);
    w.run(2, undefined, () => (fill(w), put(w, 0, -9, 12)));
    expect(awake(w)).toBe(3);
  });

  it('no arrival outside the box, with him in its corner and along its edges (the same group without a box does arrive there)', () => {
    const small = box3(-14, -1, -10, 14, 4, 10);
    const count = (amb: Partial<Amb>) => {
      let all = 0;
      let out = 0;
      let landedOut = 0;
      for (const [x, z] of [[-13.5, -9.5], [13.5, 0], [0, -9.5], [13.5, 9.5]]) {
        const w = spring(amb);
        put(w, x, z);
        w.run(15, undefined, () => (fill(w), put(w, x, z)));
        for (const e of w.events('teleport', (p) => p.phase === 'appear')) {
          all++;
          if (!inside(small, e.p.to as B)) out++;
        }
        for (const e of w.events('swipe', (p) => (w.phantoms as B[]).some((a) => a.id === p.ownerId))) if (!inside(small, e.p.pos as B)) landedOut++;
      }
      return { all, out, landedOut };
    };
    const boxed = count({ leash: small });
    const free = count({});
    console.log(`[court] arrivals outside the box: with it ${boxed.out} of ${boxed.all} (strikes from outside ${boxed.landedOut}); without ${free.out} of ${free.all}`);
    expect(boxed.all).toBeGreaterThan(12);
    expect(boxed.out).toBe(0);
    expect(free.out).toBeGreaterThan(0);
  });

  it('phased out for want of a strike, him on a 4 m top 37 m from their posts but in the court: they keep holding, and come back only by a marked arrival', () => {
    const s = trio(tied);
    const w = setupReal(s, at(0, 0, -58), court(s, s, { solids: [solid(box3(-38, 0, -1, -36, 4, 1), 'stone', 'rock')] })) as B;
    Object.assign(w.player.health, { max: 999, hp: 999 });
    w.step();
    Object.assign(w.player.pos, at(0, 0, -5)); // (he enters: see `setup`)
    w.run(1);
    expect(cues(w)).toBe(1);
    const outs = new Map<number, number>();
    const open = new Set<number>();
    const n = { out: 0, back: 0, unmarked: 0, heldS: 0 };
    w.sim.events.on('teleport', (e: B) => void (e.phase === 'appear' && open.delete(e.actorId) && n.back++));
    for (let i = 0; i < 28 * 60; i++) {
      Object.assign(w.player.pos, i < 18 * 60 ? { x: -37, y: 4.01, z: 0.7 } : { x: -34, y: 0.01, z: 4 }); // (he steps down at 18 s)
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      w.step();
      for (const q of w.phantoms as B[]) {
        if ((q.perchOuts ?? 0) > (outs.get(q.id) ?? 0)) (open.add(q.id), n.out++);
        outs.set(q.id, q.perchOuts ?? 0);
        if (!open.has(q.id)) continue;
        n.heldS += FIXED_DT;
        if (q.seq !== 'vanish' && q.seq !== 'gone') (n.unmarked++, open.delete(q.id));
      }
    }
    console.log(`[court] held on a far top: ${n.out} phase-outs, ${n.heldS.toFixed(1)} member-seconds held, ${n.back} marked returns, ${n.unmarked} unmarked`);
    expect(n.out).toBeGreaterThan(0);
    expect(n.back).toBeGreaterThan(0);
    expect(n.unmarked).toBe(0);
    expect(n.out).toBeLessThanOrEqual(3); // (each holds once, until he steps down)
  });

  it('THE BOX HOLDS HOWEVER THEY WOKE: he throws a shuriken at one white and runs out of the court — they let go after 1 s outside, no arrival outside the box', () => {
    const s = [...trio({ leash: COURT, armAfter: [REDS] }), red(131, 34, 8)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    expect(cues(w)).toBe(0); // (the red holds the road trigger)
    const a = by(w, 141);
    a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }), w.ctx());
    w.step();
    expect(cues(w)).toBe(1);
    let left = -1;
    let gone = -1;
    for (let z = -5, i = 0; i < 60 * 6 && gone < 0; i++, z = Math.max(-25, z - 9 * FIXED_DT)) {
      fill(w);
      put(w, 0, z);
      if (left < 0 && z < COURT.min.z) left = w.sim.time;
      w.step();
      if (left >= 0 && !awake(w)) gone = w.sim.time - left;
    }
    console.log(`[court] woken by his throw: let go ${gone.toFixed(3)} s after he ran out`);
    expect(gone).toBeGreaterThanOrEqual(1);
    expect(gone).toBeLessThanOrEqual(1 + 2 * FIXED_DT + 1e-9);
    for (const e of w.events('teleport', (p) => p.phase === 'appear')) expect(inside(COURT, e.p.to as B)).toBe(true);
  });

  // ---- NEVER LEFT DOWN FOR GOOD (the captain's safeguard): the circle covers the court, its shrine and ground outside it
  it('let go with him still inside the ROUND trigger: nothing springs while he is outside the box; coming back in springs it, one cue each time', () => {
    const w = spring();
    for (let k = 2; k <= 3; k++) {
      put(w, 0, -12); // outside the box, inside the 14 m circle
      w.run(4, undefined, () => void fill(w));
      expect(awake(w)).toBe(0);
      expect(cues(w)).toBe(k - 1);
      put(w, 0, -5);
      w.step();
      w.step();
      expect(cues(w)).toBe(k);
      w.run(0.5, undefined, () => void fill(w));
    }
  });

  it('respawned at a shrine INSIDE the court: they stay down while he stands there, and rise once he is 4 m from it', () => {
    const big = { leash: COURT, radius: 53 }; // (group 502's: the yard's shrine is 21 m from its centre)
    const s = trio(big);
    const w = setup(s, at(20, 0, -5), court(s));
    w.run(1);
    expect(cues(w)).toBe(1);
    put(w, 20, -5);
    w.sim.events.emit('playerRespawn', { pos: at(20, 0, -5) });
    w.run(3);
    expect(cues(w)).toBe(1);
    expect(awake(w)).toBe(0);
    put(w, 16.1, -5);
    w.run(0.2);
    expect(cues(w)).toBe(1);
    put(w, 15.9, -5);
    w.step();
    expect(cues(w)).toBe(2);
  });
});

describe('armAfter with a leash: a red counts only while its feet are in the court', () => {
  const both = { armAfter: [REDS], leash: COURT };
  it('a living red outside the box stops holding them after a full second outside (no gate: the flat rectangle); inside it holds', () => {
    const s = [...trio(both), red(131, 0, 10.5)];
    const w = setup(s, at(0, 0, -5), court(s));
    let rose = -1;
    for (let i = 0; i < 90 && rose < 0; i++) (w.step(), cues(w) && (rose = w.sim.time));
    expect(rose).toBeGreaterThanOrEqual(LIFT_CLEAR_S);
    expect(rose).toBeLessThanOrEqual(LIFT_CLEAR_S + 0.05);
    const t = [...trio(both), red(131, 34, 8)];
    const v = setup(t, at(0, 0, -5), court(t));
    v.run(2, undefined, () => void fill(v));
    expect(cues(v)).toBe(0);
  });

  it('a red stepping out and back within a second, again and again, holds them', () => {
    const s = [...trio(both), red(131, 34, 8)];
    const w = setup(s, at(0, 0, -5), court(s));
    let i = 0;
    w.run(6, undefined, () => (fill(w), put(w, 0, -5), Object.assign(by(w, 131).pos, at(34, 0, i++ % 60 < 55 ? 11 : 8))));
    expect(cues(w)).toBe(0);
  });

  it('a red chasing him OUT of the court leaves them hidden while he is outside; they rise the step he comes back in', () => {
    const s = [...trio({ ...both, radius: 53 }), red(131, 0, -40)];
    const w = setup(s, at(0, 0, -20), court(s));
    w.run(1.5, undefined, () => (fill(w), put(w, 0, -20)));
    expect(cues(w)).toBe(0);
    put(w, 0, -8);
    w.step();
    expect(cues(w)).toBe(1);
  });

  it(`a red stuck inside a wall of the court stops holding them after ${OUT_S} s`, () => {
    const s = [...trio(both), red(131, 30, 0)];
    const w = setup(s, at(0, 0, -5), court(s, s, { solids: [solid(box3(28, 0, -2, 32, 5, 2))] }));
    const r = by(w, 131);
    const hold = () => (Object.assign(r.pos, at(30, 0, 0)), Object.assign(r.vel, at(0, 0, 0)));
    let t = -1;
    for (let i = 0; i < 60 * 8 && t < 0; i++) {
      hold();
      w.step();
      if (cues(w)) t = w.sim.time;
    }
    console.log(`[court] a walled-in red: they rose ${t.toFixed(2)} s after he stood in the trigger`);
    expect(r.hp()).toBeGreaterThan(0);
    expect(t).toBeGreaterThanOrEqual(OUT_S);
    expect(t).toBeLessThan(OUT_S + 0.1);
  });

  // (a yard walled in on every side: he can not walk back, and is given up; open ground: he can walk round the wall, and holds the gate)
  it.each([['into a walled yard, with no way back: for him 30 s (AWAY_S), then it opens', true], ['onto open ground, from where he can walk back: for him as long as he stays', false]] as const)('THE GATE: a red knocked over the wall alive — the whites rise within a second; the gate waits for them; %s', (_where, yard) => {
    const s = [...trio(both), red(131, 20, 8)];
    const wall = solid(box3(-41, 0, 10, 41, 3, 10.5));
    const walls = yard ? [box3(12, 0, 10.5, 13, 6, 24), box3(27, 0, 10.5, 28, 6, 24), box3(12, 0, 23, 28, 6, 24)].map((q) => solid(q)) : [];
    const l = court(s, s, { solids: [wall, ...walls], barredGates: [{ id: 3, bar: [box3(-41, 0, -10.5, -39, 4, -10)], court: box3(-40, -0.5, -10, 40, 3, 10), groups: [REDS, WHITES] }] });
    const w = setup(s, at(0, 0, -5), l);
    const gates = new BarredGates(w.sim, { warn: () => undefined });
    const each = () => (fill(w), put(w, 0, -5), gates.step());
    w.run(1, undefined, each);
    expect(cues(w)).toBe(0);
    const r = by(w, 131);
    // (the blow: over the 3 m wall, falling outside)
    Object.assign(r.pos, at(20, 3.05, 10.2));
    Object.assign(r.vel, at(0, 2, 6));
    const t0 = w.sim.time;
    let rose = -1;
    for (let i = 0; i < 70 && rose < 0; i++) {
      w.step();
      each();
      if (cues(w)) rose = w.sim.time - t0;
    }
    console.log(`[court] knocked over the wall, ${yard ? 'into the yard' : 'onto open ground'}: they rose after ${rose.toFixed(2)} s`);
    expect(rose).toBeGreaterThan(0);
    expect(rose).toBeLessThanOrEqual(LIFT_CLEAR_S + 2 * FIXED_DT + 1e-9); // (the gate's own wait: he must be out for a full second)
    w.run(3, undefined, each);
    expect(r.alive()).toBe(true);
    expect(r.pos.z).toBeGreaterThan(10);
    expect(gates.isOpen(3)).toBe(false);
    for (const id of [141, 142, 143]) {
      for (let i = 0; i < 1200 && by(w, id).hp() > 0; i++) {
        if (by(w, id).alive()) kill(w, id);
        w.step();
        each();
      }
    }
    expect(gates.isOpen(3)).toBe(false);
    // (kept out there, more than 3 m past the footprint: nearer he counts as inside)
    w.run(AWAY_S + 1.5, undefined, () => (Object.assign(r.pos, at(20, 0.001, 14)), each()));
    expect(r.alive()).toBe(true);
    expect(gates.isOpen(3)).toBe(yard);
  });

  // ---- a barred gate waiting for the whites too: its full court box, floor band and all, is the test (Sol's gallery)
  const gated = (spawns: EnemySpawn[], over: Partial<Level> = {}) => court(spawns, spawns, { barredGates: [{ id: 3, bar: [box3(-41, 0, -10.5, -39, 4, -10)], court: box3(-40, -0.5, -10, 40, 3, 10), groups: [REDS, WHITES] }], ...over });
  const gallery = () => solid(box3(10, 0, 4, 20, 4, 9), 'wood', 'gallery');

  it('a living red up on a GALLERY inside the court’s plan: the whites rise after 1 s, and the gate waits for him too: it counts its members by identity, at any height', () => {
    const s = [...trio(both), red(131, 15, 6)];
    s[3].pos.y = 4.01;
    const w = setup(s, at(0, 0, -5), gated(s, { solids: [gallery()] }));
    const gates = new BarredGates(w.sim, { warn: () => undefined });
    const each = () => (fill(w), put(w, 0, -5), gates.step());
    let rose = -1;
    for (let i = 0; i < 90 && rose < 0; i++) {
      w.step();
      each();
      if (cues(w)) rose = w.sim.time;
    }
    console.log(`[court] a red on the gallery (feet ${by(w, 131).pos.y.toFixed(2)} m): they rose after ${rose.toFixed(2)} s`);
    expect(rose).toBeGreaterThanOrEqual(LIFT_CLEAR_S);
    expect(rose).toBeLessThanOrEqual(LIFT_CLEAR_S + 0.05);
    expect(gates.isOpen(3)).toBe(false);
    for (const id of [141, 142, 143])
      for (let i = 0; i < 1200 && by(w, id).hp() > 0; i++) {
        if (by(w, id).alive()) kill(w, id);
        w.step();
        each();
      }
    // (the red may have come down to fight: held up on the gallery, as one who cannot)
    w.run(6, undefined, () => (Object.assign(by(w, 131).pos, at(15, 4.01, 6)), each()));
    expect(by(w, 131).alive()).toBe(true);
    expect(gates.isOpen(3)).toBe(false);
    kill(w, 131);
    w.run(1.2, undefined, each);
    expect(gates.isOpen(3)).toBe(true);
  });

  it.each([
    ['wedged in a wall', at(30, 0, 0), true],
    ['on a 2.4 m block he cannot hop onto', at(30, 2.41, 0), true],
    ['on a 1 m dais', at(30, 1.01, 0), false],
  ] as const)('ARMING FOLLOWS THE GATE: a living red %s — the whites and the gate stop waiting for him on the same step, or neither does', (what, where, frees) => {
    const s = [...trio(both), red(131, 30, 0)];
    const top = what === 'wedged in a wall' ? 2.9 : where.y - 0.01;
    const w = setup(s, at(0, 0, -5), gated(s, { solids: [solid(box3(28.22, 0, -2, 32, top, 2))] }));
    const gates = new BarredGates(w.sim, { warn: () => undefined }) as B;
    const r = by(w, 131);
    Object.assign(r, { update: () => undefined }); // (he is held there: only where he stands is in question)
    const waits = () => gates.counted(gates.gates[0]).some((a: B) => a.id === 131);
    let rose = -1;
    let freed = -1;
    for (let i = 0; i < 60 * 8; i++) {
      Object.assign(r.pos, where);
      fill(w);
      put(w, 0, -5);
      w.step();
      gates.step();
      if (rose < 0 && cues(w)) rose = w.sim.time;
      if (freed < 0 && !waits()) freed = w.sim.time;
    }
    console.log(`[court] a red ${what}: the gate stopped waiting at ${freed.toFixed(2)} s, the whites rose at ${rose.toFixed(2)} s`);
    expect(r.hp()).toBeGreaterThan(0);
    if (!frees) return void expect([freed, rose]).toEqual([-1, -1]);
    expect(freed).toBeGreaterThanOrEqual(OUT_S - 0.05);
    expect(freed).toBeLessThanOrEqual(OUT_S + 0.1);
    expect(Math.abs(rose - freed)).toBeLessThanOrEqual(2 * FIXED_DT + 1e-9);
  });

  it('the same gallery without a gate that waits for them: the flat box still counts him', () => {
    const s = [...trio(both), red(131, 15, 6)];
    s[3].pos.y = 4.01;
    const l = gated(s, { solids: [gallery()] });
    l.barredGates![0].groups = [REDS];
    const w = setup(s, at(0, 0, -5), l);
    w.run(2, undefined, () => (fill(w), put(w, 0, -5), Object.assign(by(w, 131).pos, at(15, 4.01, 6))));
    expect(cues(w)).toBe(0);
  });

  it('a red knocked into the AIR who lands back in the court within a second does not release them', () => {
    const s = [...trio(both), red(131, 20, 6)];
    const w = setup(s, at(0, 0, -5), gated(s));
    const each = () => (fill(w), put(w, 0, -5));
    w.run(0.3, undefined, each);
    const r = by(w, 131);
    let above = 0;
    Object.assign(r.pos, at(20, 3.2, 6)); // (over the 3 m floor band, still rising)
    Object.assign(r.vel, at(0, 6, 0));
    for (let i = 0; i < 180; i++) {
      w.step();
      each();
      if (r.pos.y > 3) above += FIXED_DT;
    }
    console.log(`[court] knocked up: ${above.toFixed(2)} s above the floor band`);
    expect(above).toBeGreaterThan(0.2);
    expect(above).toBeLessThan(1);
    expect(r.alive()).toBe(true);
    expect(cues(w)).toBe(0);
  });

  // ---- THE GATE's STALL ALERT (the Lead): it raises the hidden group whatever the circle and the re-arm say, once nothing
  // holds them back; while a red still counts it wakes the reds alone
  const forecourt = (reds: EnemySpawn[]) => {
    const amb: Partial<Amb> = { at: at(0, 0, 4), radius: 14, armAfter: [REDS], leash: box3(-22, -1, -18, 22, 4, 10.5) };
    const s = [...trio(amb), ...reds];
    return { s, l: court(s, s, { barredGates: [{ id: 8, bar: [box3(-5, 0, 10.5, 5, 6, 11)], court: box3(-22, -0.5, -18, 22, 3, 10.5), groups: [REDS, WHITES] }] }) };
  };
  const SHRINE = at(-20, 0, -14); // (inside the court, 27 m from the trigger: the FORECOURT shrine's place)

  it('he respawns at the shrine INSIDE the court and stands still: they rise at the gate’s alert, strike him with their full warning, and the gate lifts when they are dead', () => {
    const { s, l } = forecourt([]);
    const w = setup(s, at(0, 0, 0), l);
    const gates = new BarredGates(w.sim, { warn: () => undefined });
    const stand = () => (fill(w), Object.assign((w.player as B).pos, SHRINE), Object.assign((w.player as B).vel, at(0, 0, 0)), gates.step());
    w.run(1, undefined, () => (fill(w), gates.step()));
    expect(cues(w)).toBe(1);
    stand();
    w.sim.events.emit('playerRespawn', { pos: { ...SHRINE } });
    const t0 = w.sim.time;
    let returns = 0; // (a white withdrawn for want of a place plays the cue again as it comes back: no new rising)
    w.sim.events.on('ambush', () => (w.phantoms as B[]).some((h) => h.withdrawn()) && returns++);
    w.run(STALL_ALERT_S - 1, undefined, stand);
    expect([cues(w), awake(w)]).toEqual([1, 0]);
    let rose = -1;
    for (let i = 0; i < 60 * 3 && rose < 0; i++) (w.step(), stand(), cues(w) > 1 && (rose = w.sim.time - t0));
    w.run(20, undefined, stand);
    const hits = w.events('hit', (p) => p.targetId === w.player.id && (p.attackerId as number) > 140).filter((h) => h.time > t0 + rose);
    const warn = hits.map((h) => h.time - Math.max(...w.events('enemyTelegraph', (p) => p.enemyId === h.p.attackerId).filter((t) => t.time < h.time).map((t) => t.time)));
    console.log(`[court] the shrine inside the court: they rose ${rose.toFixed(1)} s after he resumed; first cut +${(hits[0].time - t0 - rose).toFixed(1)} s; shortest warning ${Math.min(...warn).toFixed(2)} s`);
    expect(rose).toBeLessThanOrEqual(STALL_ALERT_S + 1);
    expect(hits.length).toBeGreaterThan(2);
    expect(Math.min(...warn)).toBeGreaterThanOrEqual(0.8 - 1e-6);
    expect(cues(w) - returns).toBe(2); // (the alert repeats: no second rising)
    expect(gates.isOpen(8)).toBe(false);
    for (const id of [141, 142, 143])
      for (let i = 0; i < 1200 && by(w, id).hp() > 0; i++) (by(w, id).alive() && kill(w, id), w.step(), stand());
    w.run(1.2, undefined, stand);
    expect(gates.isOpen(8)).toBe(true);
  });

  it('A RELOAD AT A SHRINE IS A REST: the level begins with him inside, the reds dead — nothing while he stands there, until the gate’s alert; 4 m away they rise with the full warning', () => {
    for (const where of [SHRINE, at(4, 0, -2)]) {
      const { s, l } = forecourt([]);
      const w = rawSetup(s, where, l);
      const gates = new BarredGates(w.sim, { warn: () => undefined });
      const stand = () => (fill(w), Object.assign((w.player as B).pos, where), gates.step());
      w.run(STALL_ALERT_S - 1, undefined, stand);
      expect([cues(w), w.events('hit').length]).toEqual([0, 0]);
      w.run(3, undefined, stand);
      expect(cues(w)).toBe(1);
      const v = rawSetup(s, at(4, 0, -2), l);
      v.run(10, undefined, () => (fill(v), put(v, 4, -2)));
      expect(cues(v)).toBe(0);
      put(v, 4, -6.1);
      v.step();
      expect(cues(v)).toBe(1);
      v.run(8, undefined, () => (fill(v), put(v, 4, -6.1)));
      const hits = v.events('hit', (p) => p.targetId === v.player.id);
      const warn = hits.map((h) => h.time - Math.max(...v.events('enemyTelegraph', (p) => p.enemyId === h.p.attackerId).filter((t) => t.time < h.time).map((t) => t.time)));
      expect(hits.length).toBeGreaterThan(0);
      expect(Math.min(...warn)).toBeGreaterThanOrEqual(0.8 - 1e-6);
    }
  });

  it('while a red still counts, the alert wakes the red and leaves the whites down', () => {
    const { s, l } = forecourt([red(131, 18, 6)]);
    const w = setup(s, SHRINE, l);
    const gates = new BarredGates(w.sim, { warn: () => undefined });
    const r = by(w, 131);
    let alerted = false;
    const each = () => {
      fill(w);
      Object.assign((w.player as B).pos, SHRINE);
      Object.assign(r.pos, at(18, 0, 6));
      gates.step();
      alerted ||= r.awareness() === 'alert';
    };
    w.run(STALL_ALERT_S - 1, undefined, () => (Object.assign(r, { aware: 'unaware', meter: 0 }), Object.assign(r, { found: false }), each(), (alerted = false)));
    w.run(1 + REALERT_S + 1, undefined, each);
    expect(alerted).toBe(true);
    expect([cues(w), awake(w)]).toEqual([0, 0]);
  });
});

describe('the last watch’s fight, and groups without the fields', () => {
  /** The whole event log of one fight, he standing at `pose` from the last red's death. */
  const fight = (amb: Partial<Amb>, standIn: boolean) => {
    const PA = PHANTOM_AI as unknown as { ambushLeash: number; leash: number };
    const keep = { a: PA.ambushLeash, l: PA.leash };
    if (standIn) PA.ambushLeash = PA.leash = 45;
    try {
      const s = [...trio(standIn ? { at: at(0, 0, 500), radius: 0.1 } : amb), red(131, 34, 8), red(132, 37, 8)]; // (in the court, far off, facing away)
      const w = setup(s, at(0, 0, -1), court(s));
      w.run(0.5);
      kill(w, 131);
      kill(w, 132);
      // the combat coder's stand-in (lastwatch.measure.test): the trigger moves onto the patio when the last red dies
      if (standIn) for (const p of w.phantoms as B[]) Object.assign(p.ambush, { at: at(0, 0, 0), radius: 14 });
      w.run(20, undefined, () => (fill(w), put(w, 0, -1)));
      return w.log.map((e) => `${e.time.toFixed(4)} ${e.type} ${JSON.stringify(e.p)}`);
    } finally {
      PA.ambushLeash = keep.a;
      PA.leash = keep.l;
    }
  };
  it('armAfter + leash give the SAME fight, event for event, as the combat coder’s stand-in', () => {
    const real = fight({ armAfter: [REDS], leash: COURT }, false);
    const stand = fight({}, true);
    expect(real.filter((l) => l.includes(' swipe ')).length).toBeGreaterThan(3);
    expect(real).toEqual(stand);
  });

  it('without the fields a living red blocks nothing, and the two distances still rule', () => {
    const s = [...trio(), red(131)];
    const w = setup(s, at(0, 0, -5), court(s));
    w.step();
    expect(cues(w)).toBe(1);
    expect((w.phantoms[0] as B).ambush).toEqual({ at: at(0, 0, 0), radius: 14 });
    const p = w.phantoms[0] as B;
    const q = (d: number) => at(p.post.x + d, 0, p.post.z);
    expect([p.inReach(q(29.9)), p.inReach(q(30.1)), p.appearFilter()(q(29.9)), p.appearFilter()(q(30.1))]).toEqual([true, false, true, false]);
    put(w, 0, -(PHANTOM_AI.ambushLeash - 0.1));
    w.run(1.5, undefined, () => void fill(w));
    expect(awake(w)).toBe(3);
    put(w, 0, -(PHANTOM_AI.ambushLeash + 0.1));
    w.run(1.1, undefined, () => void fill(w));
    expect(awake(w)).toBe(0);
  });

});
