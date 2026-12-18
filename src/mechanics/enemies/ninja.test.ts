import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { boxContains, distXZ, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { findAssassinationTarget } from '../shared/perception';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { COMBAT, NINJA, PLAYER } from '../shared/tuning';
import { createNinja, NinjaActor, NINJA_AI, squadFor, squadsOf } from './index';

const ATTACK_ACTIONS = new Set(['windup', 'strike', 'recover']);
const PI = Math.PI;

interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
function spawn(id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return { id, kind: 'ninja', pos, yaw, groupId: 1, ...extra };
}

/** Player first (update order), then ninjas. */
function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = makeTestLevel(), playerYaw = 0) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const player = new StubPlayer({ spawn: playerAt, yaw: playerYaw });
  sim.add(player);
  const ninjas = spawns.map((s) => createNinja(s, level, { shuriken: stubShuriken }) as NinjaActor);
  for (const n of ninjas) sim.add(n);
  const step = (input: InputState = emptyInput()) => sim.step(input, FIXED_DT);
  const run = (seconds: number, input: InputState | ((t: number) => InputState) = emptyInput(), each?: () => void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step(typeof input === 'function' ? input(sim.time) : input);
      each?.();
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  const awarenessOf = (id: number) => events('awareness', (p) => p.enemyId === id).map((e) => ({ level: e.p.level as string, time: e.time }));
  return { sim, log, player, ninjas, step, run, ctx, events, awarenessOf };
}
type World = ReturnType<typeof setup>;

/** Seconds until ninja `id` goes alert (Infinity within `max`). */
function timeToAlert(w: World, id: number, max: number, input: InputState = emptyInput()): number {
  const start = w.sim.time;
  for (let i = 0; i < max / FIXED_DT; i++) {
    w.step(input);
    const a = w.awarenessOf(id).find((e) => e.level === 'alert');
    if (a) return a.time - start + FIXED_DT;
  }
  return Infinity;
}

const hold = (...down: Action[]) => scriptedInput(down);

describe('patrol and guard', () => {
  it('walks its patrol route, pausing at each point and facing the travel direction', () => {
    const route = [at(-10, 0, 5), at(-4, 0, 5)];
    const w = setup([spawn(900, route[0], 0, { patrol: route })], at(-60, 0, -30));
    const n = w.ninjas[0];
    const reached = [0, 0];
    let maxOff = 0;
    let movingYawOk = true;
    w.run(16, emptyInput(), () => {
      route.forEach((p, i) => {
        if (distXZ(n.pos, p) < 0.3) reached[i]++;
      });
      maxOff = Math.max(maxOff, Math.abs(n.pos.z - 5), n.pos.x < -10.3 || n.pos.x > -3.7 ? 1 : 0);
      if (Math.abs(n.vel.x) > 1.5 && Math.sign(Math.sin(n.yaw)) !== Math.sign(n.vel.x)) movingYawOk = false;
    });
    expect(reached[0]).toBeGreaterThan(NINJA_AI.patrolPause * 60 * 0.8); // paused there
    expect(reached[1]).toBeGreaterThan(NINJA_AI.patrolPause * 60 * 0.8);
    expect(maxOff).toBeLessThan(0.3);
    expect(movingYawOk).toBe(true);
    expect(n.awareness()).toBe('unaware');
    expect(n.view()).toMatchObject({ kind: 'ninja', awareness: 'unaware', targetId: null });
  });

  it('a guard holds its post and facing', () => {
    const w = setup([spawn(900, at(-10, 0, 5), 1)], at(-60, 0, -30));
    w.run(3);
    expect(distXZ(w.ninjas[0].pos, at(-10, 0, 5))).toBeLessThan(0.05);
    expect(w.ninjas[0].yaw).toBeCloseTo(1, 2);
  });
});

describe('vision and the detection meter', () => {
  const expectedTime = (dist: number) => {
    const t = Math.min(1, Math.max(0, (dist - NINJA.detectNearDist) / (NINJA.visionRange - NINJA.detectNearDist)));
    return NINJA.detectTimeNear + (NINJA.detectTimeFar - NINJA.detectTimeNear) * t;
  };

  it('a player standing in front close by alerts in ≈ detectTimeNear', () => {
    const w = setup([spawn(900, at(-10, 0, 5), PI)], at(-10, 0, 2));
    const t = timeToAlert(w, 900, 2);
    expect(t).toBeGreaterThan(NINJA.detectTimeNear - 0.03);
    expect(t).toBeLessThan(NINJA.detectTimeNear + 0.05);
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['suspicious', 'alert']);
    w.step();
    expect(w.ninjas[0].view().targetId).toBe(w.player.id);
  });

  it('far away it takes ≈ detectTimeFar', () => {
    const w = setup([spawn(900, at(-10, 0, 16), PI)], at(-10, 0, 1));
    const t = timeToAlert(w, 900, 3);
    expect(t).toBeGreaterThan(expectedTime(15) - 0.06);
    expect(t).toBeLessThan(NINJA.detectTimeFar + 0.06);
  });

  it('a sneaking player takes about twice as long', () => {
    const near = timeToAlert(setup([spawn(900, at(-10, 0, 5), PI)], at(-10, 0, 2)), 900, 3);
    const sneak = timeToAlert(setup([spawn(900, at(-10, 0, 5), PI)], at(-10, 0, 2)), 900, 3, hold('sneak'));
    expect(sneak / near).toBeGreaterThan(1.7);
    expect(sneak / near).toBeLessThan(2.3);
  });

  it('never alerts with the player behind it', () => {
    const w = setup([spawn(900, at(-10, 0, 5), 0)], at(-10, 0, 2));
    w.run(5);
    expect(w.awarenessOf(900)).toEqual([]);
    expect(w.ninjas[0].debug().meter).toBe(0);
  });

  it('never alerts with a wall in between (wall-jump shaft wall x −45…−44)', () => {
    const w = setup([spawn(900, at(-47, 0, 74), PI / 2)], at(-42.5, 0, 74));
    w.run(5);
    expect(w.awarenessOf(900)).toEqual([]);
  });

  it('never alerts with the player above its vertical limit (on top of the crate)', () => {
    // crate stack at (10, 0..5, 28): the head is in line of sight but 51° above the ninja's eye line
    const w = setup([spawn(900, at(10, 0, 31.5), PI)], at(10, 5, 28));
    w.run(5);
    expect(w.player.pos.y).toBeGreaterThan(4.9);
    expect(w.awarenessOf(900)).toEqual([]);
  });

  it('a player hidden in the plateau grass is not seen beyond hiddenRevealRange, but is within it', () => {
    const w = setup([spawn(900, at(-5, 12, 88), 0)], at(-5, 12, 94));
    w.run(4, hold('sneak'));
    expect(w.player.stealth().hidden).toBe(true);
    expect(w.awarenessOf(900)).toEqual([]);
    const close = setup([spawn(900, at(-5, 12, 92), 0)], at(-5, 12, 94));
    close.run(3, hold('sneak'));
    expect(close.awarenessOf(900).map((e) => e.level)).toContain('alert');
  });
});

describe('hearing and investigation', () => {
  it('noise behind a wall → suspicious → walks to the spot → gives up → back to its post', () => {
    // ninja west of the shaft wall (x −45…−44), facing away; the player runs inside the shaft
    const post = at(-47, 0, 74);
    const w = setup([spawn(900, post, -PI / 2)], at(-42.5, 0, 73));
    const n = w.ninjas[0];
    w.run(0.2);
    w.run(0.3, hold('forward'));
    expect(n.awareness()).toBe('suspicious');
    const stim = n.debug().stimulus!;
    expect(stim).not.toBeNull();
    w.sim.player = null; // the player slips away: the ninja only has the sound to go on
    const d0 = distXZ(n.pos, stim);
    let closest = d0;
    let turned = false;
    w.run(8, emptyInput(), () => {
      closest = Math.min(closest, distXZ(n.pos, stim));
      if (Math.abs(n.yaw - -PI / 2) > 1) turned = true;
    });
    expect(turned).toBe(true);
    expect(closest).toBeLessThan(1.5); // walked around the wall to the spot
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['suspicious', 'unaware']);
    w.run(10);
    expect(distXZ(n.pos, post)).toBeLessThan(0.5);
    expect(Math.abs(n.yaw - -PI / 2)).toBeLessThan(0.1);
  });
});

describe('group alert', () => {
  const squad = () => [spawn(900, at(-10, 0, 5), PI), spawn(901, at(-10, 0, 12), 0), spawn(902, at(-6, 0, 14), 0), spawn(903, at(-14, 0, 16), 0, { groupId: 2 })];

  it('the spotter shouts after shoutDelay: its group goes alert, other groups do not', () => {
    const w = setup(squad(), at(-10, 0, 2));
    w.run(2);
    const spot = w.awarenessOf(900).find((e) => e.level === 'alert')!;
    expect(spot).toBeDefined();
    for (const id of [901, 902]) {
      const a = w.awarenessOf(id).find((e) => e.level === 'alert');
      expect(a).toBeDefined();
      expect(a!.time - spot.time).toBeGreaterThan(NINJA.shoutDelay - 2 * FIXED_DT);
      expect(a!.time - spot.time).toBeLessThan(NINJA.shoutDelay + 2 * FIXED_DT);
    }
    expect(w.awarenessOf(903)).toEqual([]);
  });

  it('no shout when the spotter is killed inside the delay', () => {
    const w = setup(squad(), at(-10, 0, 2));
    const spotter = w.ninjas[0];
    for (let i = 0; i < 120 && spotter.awareness() !== 'alert'; i++) w.step();
    expect(spotter.awareness()).toBe('alert');
    w.run(NINJA.shoutDelay * 0.5);
    expect(deliverHit(w.ctx(), spotter, makeHit(w.player, spotter, { kind: 'swipe', damage: 99, knockback: 4 })).killed).toBe(true);
    w.run(2);
    expect(w.awarenessOf(901)).toEqual([]);
    expect(w.awarenessOf(902)).toEqual([]);
  });
});

describe('assassination', () => {
  it('canBeAssassinatedBy: standing behind no, sneaking behind yes, above yes, alert no', () => {
    const w = setup([spawn(900, at(-10, 0, 10), 0)], at(-10, 0, 8.5));
    w.run(0.2);
    const n = w.ninjas[0];
    expect(n.canBeAssassinatedBy(w.player)).toBe(false); // standing behind
    w.run(0.2, hold('sneak'));
    expect(w.player.stealth().sneaking).toBe(true);
    expect(n.canBeAssassinatedBy(w.player)).toBe(true); // sneaking behind
    expect(findAssassinationTarget(w.ctx(), w.player)).toMatchObject({ target: n, kind: 'behind' });
    n.notice(w.ctx(), at(-10, 0, 20), 'noise');
    expect(n.awareness()).toBe('suspicious');
    expect(n.canBeAssassinatedBy(w.player)).toBe(true); // suspicious still counts
    const above = setup([spawn(900, at(-10, 0, 10), PI)], at(-60, 0, -30));
    above.run(0.1);
    above.player.pos = at(-10, 3, 10.5); // dropping onto it
    expect(above.ninjas[0].canBeAssassinatedBy(above.player)).toBe(true);
    n.notice(w.ctx(), at(-10, 0, 20), 'group');
    expect(n.canBeAssassinatedBy(w.player)).toBe(false); // alert
    const front = setup([spawn(900, at(-10, 0, 10), PI)], at(-10, 0, 8.5));
    front.run(0.2, hold('sneak'));
    expect(front.ninjas[0].canBeAssassinatedBy(front.player)).toBe(false); // in front
  });

  it('an assassination kills silently: no shout, no group alert', () => {
    const w = setup([spawn(900, at(-10, 0, 10), 0), spawn(901, at(-6, 0, 12), 0)], at(-10, 0, 8.5));
    w.run(0.3, hold('sneak'));
    const [n, other] = w.ninjas;
    const r = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0, heavy: true }));
    expect(r).toMatchObject({ applied: true, killed: true });
    w.run(2);
    expect(n.alive()).toBe(false);
    expect(n.view().anim).toBe('assassinated');
    expect(w.events('awareness')).toEqual([]);
    expect(other.awareness()).toBe('unaware');
    expect(n.receiveHit(makeHit(w.player, n, { kind: 'swipe', damage: 10, knockback: 0 }), w.ctx())).toBe(NO_HIT);
  });
});

describe('melee', () => {
  /** An alert ninja 1.5 m in front of the player, facing it. */
  const duel = () => {
    const w = setup([spawn(900, at(-10, 0, 6), PI)], at(-10, 0, 4.5));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    return w;
  };

  it('telegraph → strike timing matches the tuning; damage arrives through deliverHit', () => {
    const w = duel();
    w.run(2);
    const tel = w.events('enemyTelegraph')[0];
    expect(tel.p).toMatchObject({ enemyId: 900, kind: 'slash', duration: NINJA.slashTelegraph });
    const swipe = w.events('swipe')[0];
    expect(swipe.p).toMatchObject({ ownerId: 900, radius: NINJA.slashRadius, comboIndex: 0 });
    expect(swipe.p.arc as number).toBeCloseTo((NINJA.slashArcDeg * PI) / 180, 5);
    const hit = w.events('hit', (p) => p.attackerId === 900)[0];
    expect(hit.p).toMatchObject({ targetId: w.player.id, kind: 'enemySlash', damage: NINJA.slashDamage });
    expect(swipe.time - tel.time).toBeGreaterThanOrEqual(NINJA.slashTelegraph - 1e-9);
    expect(hit.time - tel.time).toBeGreaterThanOrEqual(NINJA.slashTelegraph - 1e-9);
    expect(hit.time - tel.time).toBeLessThan(NINJA.slashTelegraph + NINJA.slashActive);
    expect(w.events('playerDamaged')[0].p).toMatchObject({ amount: NINJA.slashDamage });
    expect(w.player.hp()).toBe(PLAYER.maxHp - NINJA.slashDamage);
    expect(w.events('hit', (p) => p.attackerId === 900).filter((e) => e.time < tel.time + NINJA.slashTelegraph + NINJA.slashActive + 0.05)).toHaveLength(1); // once per swing
  });

  it('exposes the wind-up through view(): alerted → windup progress → attack → recover', () => {
    const w = duel();
    const seen: { anim: string; p: number }[] = [];
    w.run(1.6, emptyInput(), () => seen.push({ anim: w.ninjas[0].view().anim, p: w.ninjas[0].view().animProgress }));
    const anims = seen.map((s) => s.anim);
    expect(anims).toContain('alerted');
    const iw = anims.indexOf('windup');
    expect(iw).toBeGreaterThan(-1);
    expect(anims.indexOf('attack')).toBeGreaterThan(iw);
    expect(anims.indexOf('recover')).toBeGreaterThan(anims.indexOf('attack'));
    // every timed state scrubs 0 → 1 over its full duration (plan §1.6): the renderer plays clips by this progress
    for (const [anim, dur] of [
      ['alerted', NINJA_AI.alertFlourish],
      ['windup', NINJA.slashTelegraph],
      ['attack', Math.max(NINJA.slashLungeTime, NINJA.slashActive)],
      ['recover', NINJA.slashRecover],
    ] as const) {
      const ps = seen.filter((s) => s.anim === anim).map((s) => s.p);
      expect(ps.length, anim).toBeGreaterThan(Math.floor(dur * 60) - 2);
      expect(ps[0], anim).toBeLessThan(0.2);
      expect(ps[ps.length - 1], anim).toBeGreaterThan(0.85);
      for (let i = 1; i < ps.length; i++) expect(ps[i], anim).toBeGreaterThanOrEqual(ps[i - 1]);
    }
    expect(seen.filter((s) => s.anim === 'idle' || s.anim === 'run' || s.anim === 'walk').every((s) => s.p === 0)).toBe(true);
  });

  it('a dodge inside the i-frame window evades the strike (perfectDodge, no damage)', () => {
    const w = duel();
    let dodged = false;
    w.run(2, (t) => {
      const tel = w.events('enemyTelegraph')[0];
      if (tel && !dodged && t >= tel.time + NINJA.slashTelegraph - 0.05) {
        dodged = true;
        return scriptedInput(['forward'], ['dodge']);
      }
      return emptyInput();
    });
    expect(dodged).toBe(true);
    expect(w.events('perfectDodge')).toHaveLength(1);
    const strikeEnd = w.events('enemyTelegraph')[0].time + NINJA.slashTelegraph + NINJA.slashActive + 0.05;
    expect(w.events('playerDamaged').filter((e) => e.time < strikeEnd)).toEqual([]);
  });

  it('a wall between them blocks the slash', () => {
    // ninja and player on either side of the shaft wall (x −45…−44, 1 m thick): within reach, but walled off
    const w = setup([spawn(900, at(-45.4, 0, 74), PI / 2)], at(-43.6, 0, 74));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    w.run(1.5);
    expect(w.events('playerDamaged')).toEqual([]);
  });

  it('a hit during the telegraph interrupts it (hurt) and releases the token', () => {
    const w = duel();
    const n = w.ninjas[0];
    for (let i = 0; i < 120 && w.events('enemyTelegraph').length === 0; i++) w.step();
    w.run(0.1);
    expect(n.debug().action).toBe('windup');
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 10, knockback: 4 }));
    expect(n.debug().action).toBe('hurt');
    expect(squadFor(w.sim.physics, 1).melee.has(n.id)).toBe(false);
    const t0 = w.sim.time;
    w.run(0.6);
    expect(w.events('swipe', (p) => p.ownerId === 900).filter((e) => e.time >= t0)).toEqual([]);
    expect(w.events('playerDamaged')).toEqual([]);
  });

  it('heavy hits always stagger; lethal hits leave a corpse', () => {
    const w = duel();
    const n = w.ninjas[0];
    w.run(0.2);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 5, knockback: 4, heavy: true }));
    w.step();
    expect(n.view().anim).toBe('stagger');
    w.run(NINJA.staggerTime * 0.5);
    expect(n.view().anim).toBe('stagger');
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 99, knockback: 4 }));
    w.run(NINJA.corpseTime + 0.1);
    expect(n.alive()).toBe(false);
    expect(n.view().anim).toBe('dead');
    expect(n.corpseExpired()).toBe(true);
  });
});

describe('squad', () => {
  const four = () => {
    const w = setup([spawn(900, at(-10, 0, 9.5), PI), spawn(901, at(-6.5, 0, 6), -PI / 2), spawn(902, at(-13.5, 0, 6), PI / 2), spawn(903, at(-10, 0, 2.5), 0)], at(-10, 0, 6));
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    return w;
  };

  it('a 4-ninja squad never has more than meleeTokens attackers at once, and the tokens rotate', () => {
    const w = four();
    let maxAttackers = 0;
    w.run(8, emptyInput(), () => {
      const attackers = w.ninjas.filter((n) => ATTACK_ACTIONS.has(n.debug().action)).length;
      maxAttackers = Math.max(maxAttackers, attackers);
      expect(squadFor(w.sim.physics, 1).melee.size).toBeLessThanOrEqual(NINJA.meleeTokens);
      expect(squadFor(w.sim.physics, 1).throwers.size).toBeLessThanOrEqual(NINJA.throwTokens);
    });
    expect(maxAttackers).toBeGreaterThanOrEqual(1);
    expect(maxAttackers).toBeLessThanOrEqual(NINJA.meleeTokens);
    const strikers = new Set(w.events('enemyTelegraph', (p) => p.kind === 'slash').map((e) => e.p.enemyId));
    expect(strikers.size).toBeGreaterThanOrEqual(3);
  });

  it('ring slots are spread evenly around the player', () => {
    const w = setup(
      [0, 1, 2, 3, 4, 5].map((i) => spawn(900 + i, at(-10 + 5 * Math.sin(i), 0, 6 + 5 * Math.cos(i)), 0)),
      at(-10, 0, 6),
    );
    w.sim.player = null; // nobody attacks: just ask the squad for slots
    const sq = squadFor(w.sim.physics, 1);
    w.run(0.05);
    const center = at(-10, 0, 6);
    for (const n of w.ninjas) sq.ringSlot(n.id, center); // everyone joins the ring
    const slots = w.ninjas.map((n) => sq.ringSlot(n.id, center));
    const bearings = slots.map((s) => yawOf({ x: s.x - center.x, y: 0, z: s.z - center.z })).sort((a, b) => a - b);
    for (const s of slots) expect(distXZ(s, center)).toBeCloseTo(NINJA.ringRadius, 5);
    const gaps = bearings.map((b, i) => (i === 0 ? bearings[0] + 2 * PI - bearings[bearings.length - 1] : b - bearings[i - 1]));
    for (const g of gaps) expect(g).toBeGreaterThan((2 * PI) / 7 - 1e-6);
  });

  it('in a fight the waiting ninjas take different sides of the player', () => {
    const w = four();
    w.run(1.5);
    const sq = squadFor(w.sim.physics, 1);
    const ringers = [...sq.ringers];
    const center = w.player.pos;
    const bearings = ringers.map((id) => sq.slots.get(id)!).map((s) => yawOf({ x: s.x - center.x, y: 0, z: s.z - center.z }));
    for (let i = 0; i < bearings.length; i++)
      for (let j = i + 1; j < bearings.length; j++) expect(Math.abs(Math.atan2(Math.sin(bearings[i] - bearings[j]), Math.cos(bearings[i] - bearings[j])))).toBeGreaterThan(PI / 3);
  });

  it('two Sims never share squad state, even on the same Level object', () => {
    const level = makeTestLevel();
    const a = setup([spawn(900, at(-10, 0, 6), PI)], at(-10, 0, 4.5), level);
    const b = setup([spawn(900, at(-10, 0, 6), PI)], at(-30, 0, -30), level);
    a.run(0.1);
    a.ninjas[0].notice(a.ctx(), a.player.pos, 'group');
    a.run(0.6);
    expect(squadFor(a.sim.physics, 1).melee.has(900)).toBe(true);
    expect(squadsOf(b.sim.physics)).toEqual([]);
    b.run(0.2);
    expect(squadFor(b.sim.physics, 1).melee.size).toBe(0);
    expect(b.ninjas[0].awareness()).toBe('unaware');
  });
});

describe('throwing', () => {
  it('never throws without line of sight (player up on the plateau behind the cliff)', () => {
    const w = setup([spawn(900, at(0, 0, 70), 0)], at(0, 12, 95));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    w.run(6);
    expect(w.events('throw')).toEqual([]);
  });

  it('an unreachable player in sight (on the crate) gets shurikens: telegraph, then a throw that hits', () => {
    const w = setup([spawn(900, at(10, 0, 36), PI)], at(10, 5, 28));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    w.run(6);
    const throws = w.events('throw', (p) => p.ownerId === 900);
    expect(throws.length).toBeGreaterThanOrEqual(1);
    const tel = w.events('enemyTelegraph', (p) => p.kind === 'throw')[0];
    expect(tel.p.duration).toBe(NINJA.throwTelegraph);
    expect(throws[0].time - tel.time).toBeGreaterThanOrEqual(NINJA.throwTelegraph - 1e-9);
    expect(w.events('hit', (p) => p.kind === 'enemyShuriken').length).toBeGreaterThanOrEqual(1);
    expect(w.ninjas[0].alive()).toBe(true);
  });

  it('a throw animates as windup (telegraph) → throw (release) with progress 0 → 1 and an aim vector', () => {
    const w = setup([spawn(900, at(10, 0, 36), PI)], at(10, 5, 28));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    const seen: { anim: string; p: number; aim: boolean; t: number }[] = [];
    w.run(5, emptyInput(), () => {
      const v = w.ninjas[0].view();
      seen.push({ anim: v.anim, p: v.animProgress, aim: v.aim !== null, t: w.sim.time });
    });
    const tel = w.events('enemyTelegraph', (p) => p.kind === 'throw')[0];
    const wind = seen.filter((s) => s.anim === 'windup' && s.t >= tel.time && s.t <= tel.time + NINJA.throwTelegraph + 1e-6);
    expect(wind[0].p).toBeLessThan(0.1);
    expect(wind[wind.length - 1].p).toBeGreaterThan(0.9);
    const thr = seen.filter((s) => s.anim === 'throw');
    expect(thr.length).toBeGreaterThanOrEqual(Math.floor(NINJA_AI.throwRelease * 60) - 1);
    expect(thr[thr.length - 1].p).toBeGreaterThan(0.85);
    expect(thr.every((s) => s.aim)).toBe(true);
  });
});

describe('searching', () => {
  it('alert → searching → unaware, then walks back to its post', () => {
    const post = at(-10, 0, 10);
    const w = setup([spawn(900, post, PI)], at(-60, 0, -30));
    w.sim.player = null; // ghost: the ninja only knows the shouted position
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(-10, 0, 4), 'group');
    w.run(16);
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['alert', 'searching', 'unaware']);
    const [a, s, u] = w.awarenessOf(900);
    expect(s.time - a.time).toBeGreaterThan(NINJA.loseSightTime - 0.1);
    expect(u.time - s.time).toBeGreaterThan(NINJA.searchTime - 0.1);
    expect(distXZ(n.pos, post)).toBeLessThan(0.5);
    expect(Math.abs(n.yaw - PI) < 0.1 || Math.abs(n.yaw + PI) < 0.1).toBe(true);
  });
});

describe('steering', () => {
  it('jumps the 1 m wall in its way', () => {
    // low wall at (4, 0, 20), 6 × 1 × 0.5
    const w = setup([spawn(900, at(4, 0, 16), 0)], at(-60, 0, -30));
    w.sim.player = null;
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(4, 0, 24), 'noise');
    w.run(5);
    expect(w.events('jump', (p) => p.id === 900).length).toBeGreaterThanOrEqual(1);
    expect(n.pos.z).toBeGreaterThan(22);
    expect(Math.abs(n.pos.x - 4)).toBeLessThan(2.5); // went over, not around
  });

  it('refuses deep water and walks around the pool', () => {
    const pool = makeTestLevel().zones.find((z) => z.kind === 'deepWater')!.box;
    const w = setup([spawn(900, at(-18, 0, 38), 0)], at(-60, 0, -30));
    w.sim.player = null;
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(-18, 0, 62), 'group');
    let wet = false;
    w.run(10, emptyInput(), () => {
      if (boxContains({ min: { ...pool.min, y: pool.min.y - 1 }, max: { ...pool.max, y: pool.max.y + 0.5 } }, n.pos)) wet = true;
    });
    expect(wet).toBe(false);
    expect(n.alive()).toBe(true);
  });
});

describe('determinism', () => {
  it('two identical runs produce identical squads (Rng seeded by spawn id)', () => {
    const runOnce = () => {
      const w = setup([spawn(900, at(-10, 0, 9.5), PI), spawn(901, at(-6.5, 0, 6), -PI / 2), spawn(902, at(-13.5, 0, 6), PI / 2)], at(-10, 0, 6));
      w.run(0.1);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      w.run(5);
      return JSON.stringify([w.ninjas.map((n) => [n.pos, n.yaw, n.debug().action]), w.log.map((e) => [e.type, e.time])]);
    };
    expect(runOnce()).toBe(runOnce());
  });
});
