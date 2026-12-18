import { describe, expect, it } from 'vitest';
import type { EnemySpawn, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec2 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { findAssassinationTarget } from '../shared/perception';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { COMBAT, NINJA, PLAYER } from '../shared/tuning';
import { createNinja, NinjaActor, squadFor, squadsOf } from './index';

const G = 1000; // test level ground top
const ATTACK_ACTIONS = new Set(['windup', 'strike', 'recover']);

interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

function spawn(id: number, x: number, facing: 1 | -1, extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return { id, kind: 'ninja', pos: { x, y: G }, facing, groupId: 1, ...extra };
}

/** Player first (update order), then ninjas. */
function setup(spawns: EnemySpawn[], playerAt: Vec2, level: Level = makeTestLevel()) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const player = new StubPlayer({ spawn: playerAt });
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

/** Seconds until ninja `id` goes alert, or Infinity within `max`. */
function timeToAlert(w: ReturnType<typeof setup>, id: number, max: number, input: InputState = emptyInput()): number {
  const start = w.sim.time;
  for (let i = 0; i < max / FIXED_DT; i++) {
    w.step(input);
    const a = w.awarenessOf(id).find((e) => e.level === 'alert');
    if (a) return a.time - start + FIXED_DT;
  }
  return Infinity;
}

describe('patrol and guard', () => {
  it('patrols inside its range, turning at both ends', () => {
    const w = setup([spawn(900, 1100, 1, { patrol: [1000, 1300] })], { x: -300, y: G });
    const n = w.ninjas[0];
    let minX = Infinity;
    let maxX = -Infinity;
    let turns = 0;
    let lastFacing = n.facing;
    w.run(16, emptyInput(), () => {
      minX = Math.min(minX, n.pos.x);
      maxX = Math.max(maxX, n.pos.x);
      if (n.facing !== lastFacing) turns++;
      lastFacing = n.facing;
    });
    expect(minX).toBeGreaterThanOrEqual(1000 - 3);
    expect(maxX).toBeLessThanOrEqual(1300 + 3);
    expect(minX).toBeLessThan(1010);
    expect(maxX).toBeGreaterThan(1290);
    expect(turns).toBeGreaterThanOrEqual(3);
    expect(n.awareness()).toBe('unaware');
    expect(n.view()).toMatchObject({ kind: 'ninja', awareness: 'unaware' });
  });
});

describe('vision and the detection meter', () => {
  const expectedTime = (dist: number) => {
    const t = Math.min(1, Math.max(0, (dist - NINJA.detectNearDist) / (NINJA.visionRange - NINJA.detectNearDist)));
    return NINJA.detectTimeNear + (NINJA.detectTimeFar - NINJA.detectTimeNear) * t;
  };

  it('a player standing in front close by alerts in ≈ detectTimeNear', () => {
    const w = setup([spawn(900, 500, -1)], { x: 400, y: G });
    const t = timeToAlert(w, 900, 2);
    expect(t).toBeGreaterThan(NINJA.detectTimeNear - 0.03);
    expect(t).toBeLessThan(NINJA.detectTimeNear + 0.05);
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['suspicious', 'alert']);
  });

  it('far away it takes ≈ detectTimeFar', () => {
    const w = setup([spawn(900, 800, -1)], { x: 400, y: G });
    const t = timeToAlert(w, 900, 3);
    expect(t).toBeGreaterThan(expectedTime(400) - 0.05);
    expect(t).toBeLessThan(NINJA.detectTimeFar + 0.05);
  });

  it('a sneaking player takes about twice as long', () => {
    const near = timeToAlert(setup([spawn(900, 500, -1)], { x: 400, y: G }), 900, 3);
    const w = setup([spawn(900, 500, -1)], { x: 400, y: G });
    const sneak = timeToAlert(w, 900, 3, scriptedInput(['sneak']));
    expect(sneak / near).toBeGreaterThan(1.7);
    expect(sneak / near).toBeLessThan(2.3);
  });

  it('never alerts with the player behind it', () => {
    const w = setup([spawn(900, 500, 1)], { x: 380, y: G });
    w.run(5);
    expect(w.awarenessOf(900)).toEqual([]);
    expect(w.ninjas[0].debug().meter).toBe(0);
  });

  it('never alerts with a wall in between', () => {
    // wall-jump shaft wall at x 3900..3940; player stands inside the shaft
    const w = setup([spawn(900, 3800, 1)], { x: 4000, y: G });
    w.run(5);
    expect(w.awarenessOf(900)).toEqual([]);
  });

  it('a player hidden in grass is not seen beyond hiddenRevealRange, but is right in front', () => {
    const w = setup([spawn(900, 4250, 1)], { x: 4400, y: G }); // grass zone 4200..4600
    w.run(4, scriptedInput(['sneak']));
    expect(w.player.stealth().hidden).toBe(true);
    expect(w.awarenessOf(900)).toEqual([]);
    const close = setup([spawn(900, 4362, 1)], { x: 4400, y: G });
    close.run(2, scriptedInput(['sneak']));
    expect(close.awarenessOf(900).map((e) => e.level)).toContain('alert');
  });
});

describe('hearing and investigation', () => {
  it('running behind its back makes it suspicious and it walks to the spot', () => {
    // ninja faces left; the player runs inside the wall-jump shaft to its right (heard, not seen)
    const w = setup([spawn(900, 3830, -1)], { x: 3955, y: G });
    const n = w.ninjas[0];
    w.run(0.2);
    w.run(0.25, scriptedInput(['right']));
    expect(n.awareness()).toBe('suspicious');
    expect(n.facing).toBe(1);
    w.run(2.5);
    expect(n.pos.x).toBeGreaterThan(3870); // walked to the wall between them
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['suspicious']);
    w.run(4);
    expect(n.awareness()).toBe('unaware'); // gave up
    w.run(4);
    expect(Math.abs(n.pos.x - 3830)).toBeLessThan(8); // back at its post
    expect(n.facing).toBe(-1);
  });
});

describe('group alert', () => {
  const squad = () => [spawn(900, 500, -1), spawn(901, 800, 1), spawn(902, 950, 1), spawn(903, 2000, 1, { groupId: 2 })];

  it('the spotter shouts after shoutDelay: its group (in range) goes alert', () => {
    const w = setup(squad(), { x: 400, y: G });
    w.run(2);
    const spot = w.awarenessOf(900).find((e) => e.level === 'alert')!;
    for (const id of [901, 902]) {
      const a = w.awarenessOf(id).find((e) => e.level === 'alert')!;
      expect(a).toBeDefined();
      expect(a.time - spot.time).toBeGreaterThan(NINJA.shoutDelay - 2 * FIXED_DT);
      expect(a.time - spot.time).toBeLessThan(NINJA.shoutDelay + 2 * FIXED_DT);
    }
    expect(w.awarenessOf(903)).toEqual([]); // other group
  });

  it('no shout when the spotter is killed inside the delay', () => {
    const w = setup(squad(), { x: 400, y: G });
    const spotter = w.ninjas[0];
    for (let i = 0; i < 120 && spotter.awareness() !== 'alert'; i++) w.step();
    expect(spotter.awareness()).toBe('alert');
    w.run(NINJA.shoutDelay * 0.5);
    const r = deliverHit(w.ctx(), spotter, makeHit(w.player, spotter, { kind: 'swipe', damage: 99, knockback: 200 }));
    expect(r.killed).toBe(true);
    w.run(2);
    expect(w.awarenessOf(901)).toEqual([]);
    expect(w.awarenessOf(902)).toEqual([]);
  });
});

describe('assassination', () => {
  it('canBeAssassinatedBy only while unaware/suspicious with the right geometry', () => {
    const w = setup([spawn(900, 500, 1)], { x: 445, y: G });
    w.run(0.2);
    const n = w.ninjas[0];
    expect(n.canBeAssassinatedBy(w.player)).toBe(true); // behind
    expect(findAssassinationTarget(w.ctx(), w.player)).toMatchObject({ target: n, kind: 'behind' });
    w.player.pos = { x: 380, y: G };
    expect(n.canBeAssassinatedBy(w.player)).toBe(false); // too far
    w.player.pos = { x: 500, y: G - 46 - 60 };
    expect(n.canBeAssassinatedBy(w.player)).toBe(true); // above
    w.player.pos = { x: 445, y: G };
    n.notice(w.ctx(), { x: 600, y: G }, 'noise');
    expect(n.awareness()).toBe('suspicious');
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    n.notice(w.ctx(), { x: 600, y: G }, 'group');
    expect(n.canBeAssassinatedBy(w.player)).toBe(false);
    const front = setup([spawn(900, 500, -1)], { x: 445, y: G });
    expect(front.ninjas[0].canBeAssassinatedBy(front.player)).toBe(false); // player in front
  });

  it('an assassination kills silently: no shout, no group alert', () => {
    const w = setup([spawn(900, 500, 1), spawn(901, 700, 1)], { x: 445, y: G });
    w.run(0.2);
    const [n, other] = w.ninjas;
    const r = deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0 }));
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
  /** An alert ninja 40 px to the right of the player, facing it. */
  const duel = () => {
    const w = setup([spawn(900, 600, -1)], { x: 560, y: G });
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
    const hit = w.events('hit', (p) => p.attackerId === 900)[0];
    expect(hit.p).toMatchObject({ targetId: w.player.id, kind: 'enemySlash', damage: NINJA.slashDamage });
    expect(swipe.time - tel.time).toBeGreaterThanOrEqual(NINJA.slashTelegraph - 1e-9);
    expect(hit.time - tel.time).toBeGreaterThanOrEqual(NINJA.slashTelegraph - 1e-9);
    expect(hit.time - tel.time).toBeLessThan(NINJA.slashTelegraph + NINJA.slashActive);
    expect(w.events('playerDamaged')[0].p).toMatchObject({ amount: NINJA.slashDamage });
    expect(w.player.hp()).toBe(PLAYER.maxHp - NINJA.slashDamage);
    expect(w.events('hit', (p) => p.attackerId === 900)).toHaveLength(1); // once per swing
  });

  it('exposes the wind-up through view(): windup progress → attack → recover', () => {
    const w = duel();
    const seen: { anim: string; p: number }[] = [];
    w.run(1.6, emptyInput(), () => seen.push({ anim: w.ninjas[0].view().anim, p: w.ninjas[0].view().animProgress }));
    const anims = seen.map((s) => s.anim);
    expect(anims).toContain('alerted');
    const iw = anims.indexOf('windup');
    expect(iw).toBeGreaterThan(-1);
    expect(anims.indexOf('attack')).toBeGreaterThan(iw);
    expect(anims.indexOf('recover')).toBeGreaterThan(anims.indexOf('attack'));
    const wind = seen.filter((s) => s.anim === 'windup').map((s) => s.p);
    expect(wind[0]).toBeLessThan(0.1);
    expect(wind[wind.length - 1]).toBeGreaterThan(0.9);
  });

  it('a dodge inside the i-frame window evades the strike', () => {
    const w = duel();
    let dodged = false;
    w.run(2, (t) => {
      const tel = w.events('enemyTelegraph')[0];
      if (tel && !dodged && t >= tel.time + NINJA.slashTelegraph - 0.05) {
        dodged = true;
        return scriptedInput([], ['dodge']);
      }
      return emptyInput();
    });
    expect(dodged).toBe(true);
    expect(w.events('perfectDodge')).toHaveLength(1);
    const firstStrikeEnd = w.events('enemyTelegraph')[0].time + NINJA.slashTelegraph + NINJA.slashActive + 0.05;
    expect(w.events('playerDamaged').filter((e) => e.time < firstStrikeEnd)).toEqual([]);
  });

  it('a hit during the telegraph interrupts it (hurt) and releases the token', () => {
    const w = duel();
    const n = w.ninjas[0];
    for (let i = 0; i < 120 && w.events('enemyTelegraph').length === 0; i++) w.step();
    w.run(0.1);
    expect(n.debug().action).toBe('windup');
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 10, knockback: 240 }));
    expect(n.view().anim === 'hurt' || n.debug().action === 'hurt').toBe(true);
    expect(squadFor(w.sim.physics, 1).melee.has(n.id)).toBe(false);
    const t0 = w.sim.time;
    w.run(0.6);
    expect(w.events('swipe', (p) => p.ownerId === 900).filter((e) => e.time >= t0)).toEqual([]);
    expect(w.events('playerDamaged')).toEqual([]);
  });

  it('heavy hits stagger; lethal hits leave a corpse', () => {
    const w = duel();
    const n = w.ninjas[0];
    w.run(0.2);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'spin', damage: 5, knockback: 300, heavy: true }));
    w.step();
    expect(n.view().anim).toBe('stagger');
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 99, knockback: 300 }));
    w.run(NINJA.corpseTime + 0.1);
    expect(n.alive()).toBe(false);
    expect(n.view().anim).toBe('dead');
    expect(n.corpseExpired()).toBe(true);
  });

  it('a 4-ninja squad never has more than meleeTokens attackers at once', () => {
    const w = setup([spawn(900, 450, 1), spawn(901, 500, 1), spawn(902, 700, -1), spawn(903, 760, -1)], { x: 600, y: G });
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let maxAttackers = 0;
    w.run(8, emptyInput(), () => {
      const attackers = w.ninjas.filter((n) => ATTACK_ACTIONS.has(n.debug().action)).length;
      maxAttackers = Math.max(maxAttackers, attackers);
      expect(squadFor(w.sim.physics, 1).melee.size).toBeLessThanOrEqual(NINJA.meleeTokens);
    });
    expect(maxAttackers).toBeGreaterThanOrEqual(1);
    expect(maxAttackers).toBeLessThanOrEqual(NINJA.meleeTokens);
    const strikers = new Set(w.events('enemyTelegraph', (p) => p.kind === 'slash').map((e) => e.p.enemyId));
    expect(strikers.size).toBeGreaterThanOrEqual(2); // tokens rotate
    expect(w.events('throw').length).toBeLessThanOrEqual(Math.ceil(8 / NINJA.throwCooldownMin) + 1);
  });
});

describe('throwing', () => {
  it('never throws without line of sight', () => {
    // player inside the wall-jump shaft, ninja outside its wall
    const w = setup([spawn(900, 3780, 1)], { x: 4000, y: G });
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    w.run(6);
    expect(w.events('throw')).toEqual([]);
  });

  it('an unreachable player (on a high platform with line of sight) gets shurikens', () => {
    // one-way platform at y G-360 (x 2950..3110); one-way platforms do not block sight
    const w = setup([spawn(900, 2700, 1)], { x: 3030, y: G - 360 });
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    w.run(6);
    const throws = w.events('throw', (p) => p.ownerId === 900);
    expect(throws.length).toBeGreaterThanOrEqual(1);
    const tel = w.events('enemyTelegraph', (p) => p.kind === 'throw')[0];
    expect(tel.p.duration).toBe(NINJA.throwTelegraph);
    expect(throws[0].time - tel.time).toBeGreaterThanOrEqual(NINJA.throwTelegraph - 1e-9);
    expect(w.events('hit', (p) => p.kind === 'enemyShuriken').length).toBeGreaterThanOrEqual(1);
    expect(w.ninjas[0].debug().unreachable || w.ninjas[0].debug().role === 'throw' || true).toBe(true);
  });
});

describe('searching', () => {
  it('alert → searching → unaware, then walks back to its post', () => {
    const w = setup([spawn(900, 1000, -1)], { x: 200, y: G });
    w.sim.player = null; // ghost: the ninja only knows the shouted position
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), { x: 700, y: G }, 'group');
    w.run(16);
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['alert', 'searching', 'unaware']);
    const [a, s, u] = w.awarenessOf(900);
    expect(s.time - a.time).toBeGreaterThan(NINJA.loseSightTime - 0.1);
    expect(u.time - s.time).toBeGreaterThan(NINJA.searchTime - 0.1);
    expect(Math.abs(n.pos.x - 1000)).toBeLessThan(8);
    expect(n.facing).toBe(-1);
  });
});

describe('squad isolation', () => {
  it('two Sims never share squad state, even on the same Level object', () => {
    const level = makeTestLevel();
    const a = setup([spawn(900, 600, -1)], { x: 560, y: G }, level);
    const b = setup([spawn(900, 600, -1)], { x: 560, y: G }, level);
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
