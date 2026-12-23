// LETS GO (EnemySpawn.letGo): a bandit, and the lieutenant with his men, let go of a player who runs away and walk home. The player is
// moved by hand (alive, invulnerable, never more than 6 m in one step while anybody is after him: that would count as a respawn).
import { describe, expect, it, vi } from 'vitest';
import type { HitInfo, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createShuriken } from '../combat';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { STAR_RULE_OFF, underStarRule } from '../shared/starGuard';
import { chestOf } from '../shared/targeting';
import { BANDIT, COMBAT, NINJA, UNSEEN_THROW } from '../shared/tuning';
import { BANDIT_AI, isBandit, type BanditActor } from './bandit';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

vi.setConfig({ testTimeout: 60_000 });

const DT = FIXED_DT;
const RUN_IN = LIEUTENANT.runIn as { on: boolean };
const PI = Math.PI;
const FIELD = { letGo: { post: 20, gap: 8 } };
/** s, longer than one who was hit stays on his guard against the next star */
const STAR_GUARD_S = 3.3;
type W = ReturnType<typeof setup>;
type Peek = { goingHome: boolean; letGoT: number; letGoKept: number; shoutIn: number | null; aware: string; action: string; opened: boolean; prevPlayerPos: Vec3 | null; siege: Vec3 | null };
const peek = (b: BanditActor) => b as unknown as Peek;
const going = (b: BanditActor) => peek(b).goingHome;

/** Flat ground, 120 m wide, from z = -60 to 200. */
function road(solids: Level['solids'] = []): Level {
  const lv = flatLevel(solids);
  lv.bounds = box3(-60, -30, -60, 60, 60, 200);
  lv.terrain = terrainFromFn(-60, -60, 2, 61, 131, () => 0);
  return lv;
}
/** One step with the player at `p`. */
function step(w: W, p: Vec3, speed = 0): void {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, speed));
  w.player.health.hp = w.player.health.max;
  w.player.health.invuln = 5;
  w.step();
}
/** Steps until `done` (looked at before each one), `s` seconds at most: did it come? */
function until(w: W, done: () => boolean, s: number, place: () => Vec3, each?: () => void, speed = 0): boolean {
  for (let i = 0; i < s / DT; i++) {
    if (done()) return true;
    step(w, place(), speed);
    each?.();
  }
  return done();
}
const ahead = (b: BanditActor, d: number) => () => at(b.pos.x, 0, b.pos.z + d);
const alerts = (w: W, b: BanditActor) => w.events('awareness', (p) => p.enemyId === b.id && p.level === 'alert').length;
const atHome = (b: BanditActor, post: Vec3) => b.awareness() === 'unaware' && distXZ(b.pos, post) < 0.5;
/** His way home has ended at his post, with no alert: he searches there with his senses, or has done so. */
const backAt = (b: BanditActor, post: Vec3) => !going(b) && b.awareness() !== 'alert' && distXZ(b.pos, post) < 0.5;
/** A thrown hit of the player's, delivered now, that says where it was thrown from. */
const hurl = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage: COMBAT.shurikenDamage, knockback: 0 }), thrownFrom: chestOf(w.player) });

/** A bandit 30 m from his post who lets go in this very step, the player 12 m off on the far side. */
function homeward(extra: Parameters<typeof spawn>[3] = FIELD, yaw = 0, solids: Level['solids'] = []) {
  const w = setup([spawn(301, at(0, 0, 0), yaw, extra)], at(0, 0, 60), road(solids));
  step(w, at(0, 0, 60));
  const b = w.bandits()[0];
  Object.assign(b.pos, at(0, 0, 30));
  step(w, at(0, 0, 42));
  alertOn(w, b);
  peek(b).letGoT = BANDIT_AI.letGoAfter;
  step(w, at(0, 0, 42));
  expect(going(b)).toBe(true);
  expect(b.awareness()).toBe('searching');
  return { w, b };
}

describe('a bandit lets go of a player who runs away', () => {
  it('about 1 s after both distances are passed; he walks home and is unaware only there, and keeps his wounds', () => {
    const post = at(0, 0, 0);
    const w = setup([spawn(301, post, 0, FIELD)], at(0, 0, 10), road());
    step(w, at(0, 0, 10));
    const b = w.bandits()[0];
    b.health.hp -= 20;
    alertOn(w, b);
    let over = 0;
    const went = until(w, () => going(b), 40, () => {
      const p = ahead(b, 10)();
      over = distXZ(b.pos, post) > FIELD.letGo.post ? over + 1 : 0;
      return p;
    });
    expect(went).toBe(true);
    expect(over * DT).toBeGreaterThan(BANDIT_AI.letGoAfter - 2 * DT);
    expect(over * DT).toBeLessThan(BANDIT_AI.letGoAfter + 0.1);
    const stay = { ...w.player.pos };
    let fastest = 0;
    const home = until(w, () => b.awareness() === 'unaware', 60, () => stay, () => {
      if (b.awareness() === 'unaware') expect(distXZ(b.pos, post)).toBeLessThan(0.5);
      else fastest = Math.max(fastest, Math.hypot(b.vel.x, b.vel.z) * (distXZ(b.pos, post) < 15 ? 1 : 0));
    });
    expect(home).toBe(true);
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThan(BANDIT.walkSpeed * 1.1);
    expect(b.hp()).toBe(BANDIT.hp - 20);
  });

  it('never while the player keeps 7 m ahead, 60 m from the post', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0, FIELD)], at(0, 0, 7), road());
    step(w, at(0, 0, 7));
    const b = w.bandits()[0];
    alertOn(w, b);
    const far = until(w, () => distXZ(b.pos, at(0, 0, 0)) > 60, 60, ahead(b, 7), () => expect(b.awareness()).toBe('alert'), 7);
    expect(far).toBe(true);
  });

  it('a swing he has begun he finishes first', () => {
    const { w, b } = homeward();
    let z = 0;
    until(w, () => b.awareness() === 'alert', 1, ahead(b, 7));
    const from = { ...b.pos };
    step(w, at(from.x, 0, from.z + 1.8));
    expect(b.debugStartSwing(w.ctx())).toBe(true);
    let swung = 0;
    const went = until(w, () => going(b), 3, () => at(from.x, 0, from.z + 1.8 + Math.min(14, (z += 0.4))), () => {
      if (going(b)) return;
      if (peek(b).action !== 'none') swung++;
    });
    expect(went).toBe(true);
    expect(swung * DT).toBeGreaterThan(BANDIT.swing.telegraph + BANDIT.swing.active + BANDIT.swing.recover - 0.1);
  });

  it('gives up his token and his place in the line of swings', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0, FIELD), spawn(302, at(3, 0, 0), 0)], at(0, 0, 60), road());
    step(w, at(0, 0, 60));
    const [b] = w.bandits();
    Object.assign(b.pos, at(0, 0, 30));
    step(w, at(0, 0, 42));
    alertOn(w, b);
    const sq = squadFor(w.sim.physics, 1);
    expect(sq.requestMelee(b.id)).toBe(true);
    sq.reserveSlash(b.id, w.sim.time + 0.5);
    const landing = w.sim.time + 0.5;
    expect(sq.canSlash(302, landing)).toBe(false);
    peek(b).letGoT = BANDIT_AI.letGoAfter;
    step(w, at(0, 0, 42));
    expect(going(b)).toBe(true);
    expect(sq.melee.has(b.id)).toBe(false);
    expect(sq.canSlash(302, landing)).toBe(true);
  });
});

describe('on his way home', () => {
  for (const d of [9, 12, 16])
    for (const [where, side] of [['behind him', 1], ['before his eyes', -1]] as const)
      it(`the player ${d} m ${where}, in the open all the way: he reaches his post without an alert`, () => {
        const { w, b } = homeward();
        const before = alerts(w, b);
        const home = until(w, () => backAt(b, at(0, 0, 0)), 60, ahead(b, side * d), () => expect(b.awareness()).toBe('searching'));
        expect(home).toBe(true);
        expect(alerts(w, b)).toBe(before);
        // (from here on he has his senses: with the player out of his sight his search ends as any other)
        expect(until(w, () => b.awareness() === 'unaware', NINJA.searchTime + 0.1, () => at(0, 0, 90))).toBe(true);
        expect(atHome(b, at(0, 0, 0))).toBe(true);
        expect(alerts(w, b)).toBe(before);
      });

  for (const [faces, yaw] of [['toward him', 0], ['away from him', PI]] as const)
    it(`the player follows him home 9 m behind and stands 8.5 m from his post, in plain view (the post faces ${faces}): never unaware, he sees him`, () => {
      const { w, b } = homeward(FIELD, yaw);
      const before = alerts(w, b);
      const post = at(0, 0, 0);
      expect(until(w, () => distXZ(b.pos, post) < 0.5 && (!going(b) || b.awareness() !== 'searching'), 60, ahead(b, 9))).toBe(true);
      const t0 = w.sim.time;
      let saw = Infinity, unaware = b.awareness() === 'unaware' ? 1 : 0;
      until(w, () => false, 10, () => at(0, 0, 8.5), () => {
        if (b.awareness() === 'unaware') unaware++;
        if (b.awareness() === 'alert') saw = Math.min(saw, w.sim.time - t0);
      });
      console.log(`[followed] post facing ${faces}: alert ${saw.toFixed(2)} s after he is home, unaware for ${unaware} steps`);
      expect(unaware).toBe(0);
      expect(saw).toBeLessThan(NINJA.searchTime);
      expect(alerts(w, b)).toBeGreaterThan(before);
    });

  it.each<[string, Level['solids'], (z: number) => Vec3, boolean]>([
    ['5 m off behind a wall, silent: he walks on', [solid(box3(2.5, -1, -8, 3, 5, 40))], (z) => at(5, 0, z), false],
    ['5 m off in plan and 20 m above him on a cliff, silent: he walks on', [solid(box3(4, -1, -12, 30, 20, 40))], (z) => at(5, 20, z), false],
    ['5 m off in plain view: he wakes', [], (z) => at(5, 0, z), true],
  ])('the player %s', (name, solids, place, wakes) => {
    const { w, b } = homeward(FIELD, 0, solids);
    const before = alerts(w, b);
    const z0 = b.pos.z;
    until(w, () => backAt(b, at(0, 0, 0)) || b.awareness() !== 'searching', 60, () => place(b.pos.z));
    console.log(`[senses] ${name}: ${b.awareness()} after ${(z0 - b.pos.z).toFixed(1)} of ${z0.toFixed(1)} m`);
    expect(b.awareness()).toBe(wakes ? 'alert' : 'searching');
    expect(alerts(w, b)).toBe(before + (wakes ? 1 : 0));
    if (wakes) expect(z0 - b.pos.z).toBeLessThan(1);
    else expect(backAt(b, at(0, 0, 0))).toBe(true);
  });

  it('a far throw that the cap turns brings him round, but does not keep him: he lets go again after 1 s', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0, FIELD)], at(0, 0, 60), road());
    step(w, at(0, 0, 60));
    const b = w.bandits()[0];
    Object.assign(b.pos, at(0, 0, 30));
    step(w, at(0, 0, 60));
    // (each when his guard against stars, STAR_GUARD_S after the one before, is down again: or he turns it, and not the cap)
    for (let k = 0; k < UNSEEN_THROW.cap / COMBAT.shurikenDamage; k++) {
      if (k) until(w, () => false, STAR_GUARD_S, ahead(b, 30));
      expect(hurl(w, b).applied).toBe(true);
    }
    // (these landed and keep him for letGoHit s; after that he is searching, having lost him)
    until(w, () => false, BANDIT_AI.letGoHit + 0.2, ahead(b, 30));
    expect([going(b), b.awareness()]).toEqual([false, 'searching']);
    expect(distXZ(b.pos, at(0, 0, 0))).toBeGreaterThan(FIELD.letGo.post);
    expect(hurl(w, b)).toMatchObject({ applied: false, deflected: true });
    expect(b.awareness()).toBe('alert');
    const t0 = w.sim.time;
    const went = until(w, () => going(b), 3, ahead(b, 30));
    console.log(`[turned throw] he lets go ${went ? (w.sim.time - t0).toFixed(2) : 'not'} s after it`);
    expect(went).toBe(true);
    expect(w.sim.time - t0).toBeGreaterThan(BANDIT_AI.letGoAfter - 2 * DT);
    expect(w.sim.time - t0).toBeLessThan(BANDIT_AI.letGoAfter + 0.2);
  });

  it('home again, a player in plain view is noticed by the ordinary rules, no sooner', () => {
    const { w, b } = homeward();
    const p = () => at(0, 0, 12);
    // (he comes by him on the way: out of his way until he is home)
    expect(until(w, () => b.awareness() === 'unaware', 60, () => at(0, 0, -50))).toBe(true);
    const t0 = w.sim.time;
    expect(until(w, () => b.awareness() === 'alert', 6, p)).toBe(true);
    expect(w.sim.time - t0).toBeGreaterThan(0.25);
  });

  it('the player within 8 m brings him round, also near his post, and he fights', () => {
    const { w, b } = homeward();
    expect(until(w, () => b.pos.z < 12, 60, ahead(b, 9))).toBe(true);
    expect(going(b)).toBe(true);
    step(w, ahead(b, 7)());
    expect(b.awareness()).toBe('alert');
    const stand = at(b.pos.x, 0, b.pos.z + 2);
    expect(until(w, () => w.events('enemyTelegraph', (e) => e.enemyId === b.id).length > 0, 6, () => stand)).toBe(true);
    expect(b.awareness()).toBe('alert');
  });

  it(`a hit brings him round, and he does not let go again for ${BANDIT_AI.letGoHit} s`, () => {
    const { w, b } = homeward();
    const back = { x: b.pos.x, y: 1, z: b.pos.z + 0.5 };
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'shuriken', damage: 8, knockback: 2.5, pos: back }));
    expect(b.awareness()).toBe('alert');
    const t0 = w.sim.time;
    expect(until(w, () => going(b), 8, ahead(b, 12))).toBe(true);
    expect(w.sim.time - t0).toBeGreaterThanOrEqual(BANDIT_AI.letGoHit - 1e-6);
    expect(w.sim.time - t0).toBeLessThan(BANDIT_AI.letGoHit + 0.2);
  });

  it('he is deaf to a mate without the field who still sees the player, shouts and shares', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0, FIELD), spawn(302, at(3, 0, 0), 0)], at(0, 0, 60), road());
    step(w, at(0, 0, 60));
    const [b, mate] = w.bandits();
    Object.assign(b.pos, at(0, 0, 30));
    Object.assign(mate.pos, at(3, 0, 30));
    step(w, at(0, 0, 42));
    alertOn(w, b);
    alertOn(w, mate);
    peek(b).letGoT = BANDIT_AI.letGoAfter;
    step(w, at(0, 0, 42));
    expect(going(b)).toBe(true);
    const before = alerts(w, b);
    let shouts = 0;
    let n = 0;
    const home = until(w, () => backAt(b, at(0, 0, 0)), 60, () => {
      // (not on his last metre: the shout would reach him in the very step he is home and has his ears again)
      if (mate.awareness() === 'alert' && b.pos.z > 1 && n++ % 60 === 0) {
        peek(mate).shoutIn = 0.001;
        shouts++;
      }
      b.notice(w.ctx(), { ...w.player.pos }, 'group');
      b.relay(w.ctx(), { ...w.player.pos }, w.sim.time);
      return ahead(b, 12)();
    }, () => {
      if (!backAt(b, at(0, 0, 0))) expect(going(b)).toBe(true);
    });
    expect(home).toBe(true);
    expect(shouts).toBeGreaterThan(2);
    expect(alerts(w, b)).toBe(before);
  });
});

describe('struck from behind on his way home', () => {
  const swipe = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 3 }) as HitInfo);
  /** The real shuriken, thrown by the player where he stands; what it cost. */
  const thrown = (w: W, b: BanditActor): number => {
    const from = { ...w.player.pos };
    const n = w.events('hit', (e) => e.targetId === b.id).length;
    throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', pos: at(from.x, 1.1, from.z), vel: at(0, 0, -30), damage: COMBAT.shurikenDamage, hitKind: 'shuriken', gravity: 0 });
    expect(until(w, () => w.events('hit', (e) => e.targetId === b.id).length > n, 1, () => from)).toBe(true);
    return w.events('hit', (e) => e.targetId === b.id)[n].p.damage as number;
  };
  /** A bandit facing the player (yaw 0) or turned away from him, alerted or not. */
  const facing = (yaw: number, d: number, alerted: boolean) => {
    const w = setup([spawn(301, at(0, 0, 0), yaw)], at(0, 0, d), road());
    step(w, at(0, 0, d));
    const b = w.bandits()[0];
    if (alerted) alertOn(w, b);
    step(w, at(0, 0, d));
    return { w, b };
  };

  it('by a light sword blow: what it costs an alerted bandit from the front; no assassination; he turns', () => {
    const front = facing(0, 1.4, true);
    const cost = swipe(front.w, front.b).damage;
    const { w, b } = homeward();
    until(w, () => false, 0.5, ahead(b, 12)); // (he has his back to the player)
    Object.assign(w.player.pos, ahead(b, 1.4)());
    peek(b).prevPlayerPos = { ...w.player.pos }; // (he has come up in one bound: no respawn)
    w.player.sneaking = true;
    expect(b.canBeAssassinatedBy(w.player)).toBe(false);
    peek(b).aware = 'unaware'; // (the same place behind an unaware one would do)
    expect(b.canBeAssassinatedBy(w.player)).toBe(true);
    peek(b).aware = 'searching';
    w.player.sneaking = false;
    const hp = b.hp();
    expect(swipe(w, b)).toMatchObject({ applied: true, killed: false, damage: cost });
    expect(hp - b.hp()).toBe(cost);
    expect(b.awareness()).toBe('alert');
    const p = { ...w.player.pos };
    until(w, () => false, 0.7, () => p);
    expect(forwardFromYaw(b.yaw).z).toBeGreaterThan(0.5);
  });

  it('by a shuriken: the same, not the double an unaware one takes', () => {
    const front = facing(0, 12, true);
    const cost = thrown(front.w, front.b);
    const asleep = facing(PI, 12, false);
    expect(thrown(asleep.w, asleep.b)).toBe(cost * COMBAT.shurikenSneakMul);
    const { w, b } = homeward();
    until(w, () => false, 0.5, ahead(b, 12));
    expect(thrown(w, b)).toBe(cost);
    expect(b.awareness()).toBe('alert');
    const p = { ...w.player.pos };
    until(w, () => false, 0.7, () => p);
    expect(forwardFromYaw(b.yaw).z).toBeGreaterThan(0.5);
  });
});

describe('no way home: he has followed the player down a drop he cannot climb', () => {
  /** His post on a ledge 4 m up (the whole width of a narrow ground, as far as z = 22), the player below: he follows him down by
   *  himself; then the player runs off, and he lets go. */
  function stranded() {
    const lv = flatLevel([solid(box3(-13, -1, -13, 13, 4, 22))]);
    lv.bounds = box3(-12, -30, -12, 12, 60, 70);
    lv.terrain = terrainFromFn(-12, -12, 1, 25, 83, () => 0);
    const w = setup([spawn(301, at(0, 4, 0), 0, FIELD)], at(0, 0, 60), lv);
    step(w, at(0, 0, 60));
    const b = w.bandits()[0];
    let n = 0;
    const foot = () => {
      if (n++ % 20 === 0) b.relay(w.ctx(), { ...w.player.pos }, w.sim.time); // (the edge hides him: he is told where he is)
      return at(0, 0, 27);
    };
    step(w, at(0, 0, 27));
    expect(until(w, () => b.pos.y < 0.3, 20, foot), 'down there after him').toBe(true);
    let z = 27;
    const off = () => at(0, 0, (z = Math.min(66, z + 5.5)));
    expect(until(w, () => going(b), 8, off), 'he lets go').toBe(true);
    return { w, b, off };
  }

  it('within 15 s he has his senses again, and notices a player who walks past 9 m off in plain view', () => {
    const { w, b, off } = stranded();
    const t0 = w.sim.time;
    const ended = until(w, () => !going(b), 15, off);
    const deaf = w.sim.time - t0;
    expect(ended, 'his way home has ended').toBe(true);
    expect(b.awareness()).toBe('searching');
    expect(b.pos.y).toBeLessThan(0.3);
    const from = { ...b.pos };
    let x = -8;
    const saw = until(w, () => b.awareness() === 'alert', 4, () => at((x += 4 * DT), 0, from.z + 9));
    console.log(`[no way] deaf for ${deaf.toFixed(1)} s at (${from.x.toFixed(1)}, ${from.z.toFixed(1)}); the player walks past: ${b.awareness()} with him at x ${x.toFixed(1)}`);
    expect(saw).toBe(true);
  });

  it('without the player: a minute long he is never unaware down there; he searches, tries the way again, and meets a player he sees while he tries', () => {
    const { w, b, off } = stranded();
    b.health.hp -= 20;
    expect(until(w, () => !going(b), 15, off)).toBe(true);
    let tries = 0, trying = 0, calm = 0, was = false;
    until(w, () => false, 60, off, () => {
      if (going(b) && !was) tries++;
      was = going(b);
      if (was) trying++;
      if (b.awareness() === 'unaware') calm++;
    });
    expect(until(w, () => going(b), 20, off), 'he tries again').toBe(true);
    until(w, () => false, 1, off);
    const from = { ...b.pos };
    const met = until(w, () => b.awareness() === 'alert', 0.5, () => at(0, 0, from.z + 16));
    console.log(`[no way] in 60 s ${tries} tries, ${(trying * DT).toFixed(1)} s of them on the way, unaware for ${calm} steps; the player 16 m off in plain view while he tries: ${b.awareness()}`);
    expect(calm).toBe(0);
    expect(tries).toBeGreaterThan(1);
    expect(b.maxHp() - b.hp(), 'nor whole').toBe(20);
    expect(met).toBe(true);
  });
});

describe('on the way home, and beside it', () => {
  it('a throw past the cap sparks off him and he walks on; one that lands wakes him', () => {
    const throwAt = (spent: boolean) => {
      const { w, b } = homeward();
      const far = () => at(0, 0, b.pos.z + 34);
      until(w, () => false, 0.5, far);
      if (spent) (b as unknown as { unseenThrow: { took(n: number): void } }).unseenThrow.took(UNSEEN_THROW.cap);
      const r = hurl(w, b);
      const sparks = w.events('deflect', (e) => e.targetId === b.id).length, now = b.awareness();
      let stopped = 0;
      until(w, () => false, 2, far, () => void (going(b) || stopped++));
      return { applied: r.applied, sparks, now, stopped };
    };
    const over = throwAt(true), lands = throwAt(false);
    console.log(`[past the cap] over it: ${JSON.stringify(over)}; one that lands: ${JSON.stringify(lands)}`);
    expect(over).toEqual({ applied: false, sparks: 1, now: 'searching', stopped: 0 });
    expect(lands).toMatchObject({ applied: true, now: 'alert' });
  });

  it('MEASURED ONLY: a player who hovers at the edge of 8 m for 30 s, and throws whenever he has turned his back', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, FIELD, 'lieutenant')], at(0, 0, 60), road());
    step(w, at(0, 0, 60));
    const he = w.bandits()[0];
    Object.assign(he.pos, at(0, 0, 60));
    step(w, at(0, 0, 67));
    alertOn(w, he);
    let turns = 0, was = false, next = 0, inBack = 0, thrown = 0, back = 0;
    for (let i = 0; i < 30 * 60; i++) {
      const t = i * DT;
      step(w, at(0, 0, he.pos.z + 8 + 0.4 * Math.sin((2 * PI * t) / 3)));
      if (going(he) && !was) turns++;
      was = going(he);
      if (was) back++;
      if (was && t >= next) {
        next = t + COMBAT.shurikenRegen;
        thrown++;
        if (hurl(w, he).applied) inBack++;
      }
    }
    console.log(`[hover] 30 s at 7.6 to 8.4 m: he turns round ${turns} times and walks home for ${(back * DT).toFixed(1)} s, begins ${w.events('enemyTelegraph', (e) => e.enemyId === 900).length} attacks; ${thrown} stars thrown at his back, ${inBack} landed, ${he.maxHp() - he.hp()} of ${he.maxHp()} health; he stands ${distXZ(he.pos, at(0, 0, 0)).toFixed(0)} m from his post`);
    expect(turns + inBack).toBeGreaterThanOrEqual(0);
  });
});

describe('the star rule', () => {
  it('every bandit has taken it: the lieutenant, his men, and one who guards a border', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant'), spawn(901, at(-2, 0, 0), 0), spawn(902, at(2, 0, 0), 0, FIELD)], at(0, 0, 40), road());
    expect(w.bandits().map((b) => underStarRule(b) !== null)).toEqual([true, true, true]);
  });
});

describe('without the field', () => {
  // (fingerprints of every step, recorded with bandit.ts and lieutenant.ts of main 0624a301, before the border, the wading and the far throws;
  //  numbers to a millimetre: the raw ones differ in the last digits between a Mac and GitHub's machines, for main's own files as well)
  const MAIN: Record<string, string> = { 'bandit, water': 'd8fecb5a', 'bandit, far throws': 'bb0cf140', 'bandit, runaway': '440a2df3', 'lieutenant, water': '8d902c38', 'lieutenant, far throws': 'a13f29f9', 'lieutenant, runaway': '081e5727' };
  // (but for the guard against stars, and the lieutenant's run-in: both switched off here)
  it.each(['bandit', 'lieutenant'] as const)('a %s without it is step for step as on main: in water, under throws from 27 m, after a player who runs away', (kind) => {
    STAR_RULE_OFF.add(kind);
    if (kind === 'lieutenant') RUN_IN.on = false;
    const got: Record<string, string> = {};
    const scene = (name: string, level: Level, secs: number, player: (t: number, b: BanditActor) => Vec3, each: (i: number, w: W, b: BanditActor) => void) => {
      const w = setup([spawn(900, at(0, name === 'water' ? -0.5 : 0, 0), 0, {}, kind)], player(0, { pos: at(0, 0, 0) } as BanditActor), level, 0, { check: false });
      const b = w.bandits()[0];
      let h = 2166136261 >>> 0;
      for (let i = 0; i < secs * 60; i++) {
        step(w, player(i * DT, b));
        each(i, w, b);
        const v = b.view();
        // (to a millimetre: the last digits differ from machine to machine)
        const s = JSON.stringify([b.pos, b.vel, b.yaw, b.hp(), b.awareness(), v.anim, v.guard ?? null, b.debug().lastKnown], (_k, n) => (typeof n === 'number' ? Math.round(n * 1e3) / 1e3 : n));
        for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
      }
      got[`${kind}, ${name}`] = h.toString(16).padStart(8, '0');
    };
    const lake = road();
    lake.terrain = terrainFromFn(-60, -60, 2, 61, 131, () => -0.5);
    lake.rivers = [{ points: [{ x: 0, y: -60 }, { x: 0, y: 200 }], widths: [120, 120], surfaceY: [0, 0], flow: 0 }];
    // (he goes after a player 9 m ahead of him, who stands still in the end and is fought)
    scene('water', lake, 12, (t, b) => at(0, -0.5, t < 8 ? b.pos.z + 9 : Math.min(b.pos.z + 9, 70)), (i, w, b) => void (i === 2 && b.notice(w.ctx(), { ...w.player.pos }, 'boss')));
    // (his back to a thrower he cannot see, five throws, and three more on his way)
    scene('far throws', road(), 12, () => at(0, 0, -27), (i, w, b) => void ((i === 12 || i === 14 || i === 16 || i === 18 || i === 20 || i === 90 || i === 150 || i === 210) && hurl(w, b)));
    // (a player who runs 9 m/s, 60 s: he loses him, searches, goes home)
    scene('runaway', road(), 60, (t) => at(0, 0, Math.min(190, 8 + Math.max(0, t - 2) * 14)), (i, w, b) => void (i === 2 && b.notice(w.ctx(), { ...w.player.pos }, 'boss')));
    STAR_RULE_OFF.delete(kind);
    RUN_IN.on = true;
    for (const [k, v] of Object.entries(got)) console.log(`[as main] ${k}: ${v} (recorded ${MAIN[k]})`);
    for (const [k, v] of Object.entries(got)) expect(v, k).toBe(MAIN[k]);
  });
  // (this compares with a field that can never be fulfilled, not with the code before it)
  it('every step is the same as with a field whose distances are never passed', () => {
    const scene = (extra: Parameters<typeof spawn>[3]) => {
      const w = setup([spawn(301, at(0, 0, 0), 0, extra), spawn(302, at(-3, 0, 0), 0, extra), spawn(900, at(3, 0, 0), 0, extra, 'lieutenant')], at(0, 0, 6), road());
      const rows: string[] = [];
      let z = 6;
      for (let i = 0; i < 30 * 60; i++) {
        // he stands, runs, stands again, is hit now and then, and runs out of sight
        if ((i > 300 && i < 600) || i > 1000) z = Math.min(150, z + 9 * DT);
        step(w, at(0, 0, z), i > 300 ? 9 : 0);
        if (i % 97 === 50) for (const b of w.bandits()) if (b.alive()) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 2, knockback: 3 }));
        rows.push(JSON.stringify(w.bandits().map((b) => b.view())));
      }
      return { rows, events: w.log.length };
    };
    const without = scene({});
    for (const letGo of [{ post: 1e9, gap: 0 }, { post: 0, gap: 1e9 }]) {
      const inert = scene({ letGo });
      expect(inert.rows.findIndex((r, i) => r !== without.rows[i])).toBe(-1);
      expect(inert.events).toBe(without.events);
    }
  });
});

describe('the lieutenant and his men turn round together', () => {
  const POSTS: Record<number, Vec3> = { 900: at(0, 0, 0), 901: at(-2, 0, 0), 902: at(2, 0, 0) };
  function three(playerAt: Vec3, yaw: number, solids: Level['solids'] = [], field: Parameters<typeof spawn>[3] = FIELD) {
    const w = setup([spawn(900, POSTS[900], yaw, field, 'lieutenant'), spawn(901, POSTS[901], yaw, field), spawn(902, POSTS[902], yaw, field)], playerAt, road(solids));
    step(w, playerAt);
    const all = w.sim.actors.filter(isBandit) as BanditActor[];
    const he = all.find(isLieutenant) as LieutenantActor;
    const men = all.filter((a) => a !== he);
    return { w, he, men, all };
  }
  const wound = (all: BanditActor[]) => all.forEach((a) => (a.health.hp -= 20));
  const whole = (a: BanditActor) => a.hp() === (isLieutenant(a) ? LIEUTENANT.hp : BANDIT.hp);
  const allHome = (all: BanditActor[]) => all.every((a) => atHome(a, POSTS[a.id]));

  it('a runner at 9 m/s: all three turn, no more than 45 m from their posts, are home within 60 s, unaware and whole; the next fight opens like the first', () => {
    let z = -2;
    const { w, he, men, all } = three(at(4, 0, z), PI);
    wound(all);
    for (const a of all) alertOn(w, a);
    const turned = new Set<number>();
    let far = 0;
    const run = () => at(4, 0, (z = Math.min(88, z + 9 * DT)));
    const look = () => {
      for (const a of all) {
        far = Math.max(far, distXZ(a.pos, POSTS[a.id]));
        if (going(a)) {
          turned.add(a.id);
          expect(whole(a), `${a.id} on the way`).toBe(false);
        }
        if (turned.has(a.id) && !going(a)) expect(backAt(a, POSTS[a.id]), `${a.id}`).toBe(true);
      }
    };
    expect(until(w, () => turned.size === 3, 30, run, look, 9)).toBe(true);
    expect(until(w, () => allHome(all), 60 + NINJA.searchTime, run, look)).toBe(true);
    step(w, run()); // (whole on his first step unaware)
    expect(far).toBeGreaterThan(20);
    expect(far).toBeLessThan(45);
    for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
    // the runner comes back: his men first, then his guard
    until(w, () => false, 1, run);
    expect(peek(he).opened).toBe(false);
    const guards = he.stats.guards;
    const t0 = w.sim.time;
    const back = () => at(0, 0, -5);
    expect(until(w, () => he.awareness() === 'alert', 3, back)).toBe(true);
    until(w, () => false, LIEUTENANT.menFirst - 0.5, back);
    expect(he.stats.guards).toBe(guards);
    const first = w.events('enemyTelegraph').find((e) => e.time >= t0);
    expect(men.map((m) => m.id)).toContain(first?.p.enemyId);
    expect(until(w, () => he.stats.guards > guards, 12, back)).toBe(true);
  });

  it('a wall 24 m wide stands between them and their posts, a gate at one end: all three are home and whole all the same', () => {
    // (they come out by the gate after him; the straight way back ends at the wall)
    const { w, he, all } = three(at(0, 0, 60), 0, [solid(box3(-14, -1, 12, 10, 4, 13))]);
    wound(all);
    Object.assign(he.pos, at(0, 0, 26));
    Object.assign(all.find((a) => a.id === 901)!.pos, at(-2, 0, 25));
    Object.assign(all.find((a) => a.id === 902)!.pos, at(2, 0, 25));
    const p = at(0, 0, 37);
    step(w, p);
    for (const a of all) alertOn(w, a);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, p);
    for (const a of all) expect(going(a), `${a.id}`).toBe(true);
    const t0 = w.sim.time;
    const came = until(w, () => allHome(all), 90 + NINJA.searchTime, () => p);
    step(w, p); // (whole on his first step unaware)
    console.log(`[home] round the wall: ${came ? `all home after ${(w.sim.time - t0).toFixed(1)} s` : 'NOT home'} | ${all.map((a) => `${a.id} (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}) ${a.awareness()} ${a.hp()}`).join(', ')}`);
    expect(came).toBe(true);
    for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
  });

  it('three rounds of hit from hiding, out of sight, back when they are home: full health at the start of each, wounded until then', () => {
    // (a closed hut beside the player: in there nobody sees or finds him)
    const { w, all } = three(at(0, 0, 13), 0, [
      solid(box3(2.5, -1, 12.5, 6.5, 5, 13)), solid(box3(2.5, -1, 16, 6.5, 5, 16.5)), solid(box3(2.5, -1, 13, 3, 5, 16)), solid(box3(6, -1, 13, 6.5, 5, 16)),
    ]);
    const open = at(0, 0, 13), hidden = at(4.5, 0, 14.5);
    let letGo = false;
    for (let round = 0; round < 3; round++) {
      for (const a of all) expect(whole(a), `round ${round}, ${a.id}`).toBe(true);
      for (const a of all) deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 6, knockback: 0 }));
      until(w, () => false, 0.5, () => open);
      const hp = all.map((a) => a.hp());
      let healed = '';
      const home = until(w, () => allHome(all), 60, () => hidden, () => all.forEach((a, i) => {
        letGo ||= going(a);
        if (!atHome(a, POSTS[a.id]) && a.hp() > hp[i]) healed ||= `${a.id} ${a.awareness()} ${distXZ(a.pos, POSTS[a.id]).toFixed(1)} m from his post`;
      }));
      console.log(`[whole] round ${round}: ${hp.join(' / ')} when he hides; home ${home} | ${all.map((a) => `${a.id} ${a.awareness()} (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}) ${a.hp()}`).join(', ')}`);
      expect(home).toBe(true);
      expect(healed).toBe('');
      until(w, () => false, 0.2, () => hidden);
    }
    expect(letGo).toBe(false); // (they lost him from sight: this is not the rule of the two distances)
  });

  it('one killed at his post stays dead, and without the field nobody heals', () => {
    const { w, all } = three(at(0, 0, 60), 0);
    const man = all.find((a) => a.id === 901)!;
    man.health.damage(1000);
    (man as unknown as { die(silent: boolean, hit: null): void }).die(true, null);
    until(w, () => false, 5, () => at(0, 0, 60));
    expect(man.alive()).toBe(false);
    const plain = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant'), spawn(901, at(-2, 0, 0), 0)], at(0, 0, 60), road());
    step(plain, at(0, 0, 60));
    for (const b of plain.bandits()) b.health.hp -= 20;
    const hp = plain.bandits().map((b) => b.hp());
    until(plain, () => false, 5, () => at(0, 0, 60));
    expect(plain.bandits().map((b) => b.hp())).toEqual(hp);
  });

  it('the runner stops 6 m before him, 30 m from his post: he fights on; runs again: he lets go', () => {
    const { w, he, all } = three(at(0, 0, 7), 0);
    for (const a of all) alertOn(w, a);
    expect(until(w, () => distXZ(he.pos, POSTS[900]) > 30, 60, ahead(he, 7), () => expect(going(he)).toBe(false), 7)).toBe(true);
    const stop = ahead(he, 6)();
    until(w, () => false, 3, () => stop, () => {
      expect(he.awareness()).toBe('alert');
      expect(going(he)).toBe(false);
    });
    let z = stop.z;
    expect(until(w, () => going(he), 15, () => at(stop.x, 0, (z += 9 * DT)), undefined, 9)).toBe(true);
    for (const a of all) if (distXZ(a.pos, w.player.pos) > 8.5 && peek(a).action === 'none') expect(going(a) || atHome(a, POSTS[a.id]), `${a.id}`).toBe(true); // (a man may have gone before him)
  });

  it('at a perch 25 m from his post, the player up there out of the gap: all let go in one step, the guard goes down, nobody stays in his line', () => {
    const top = at(0, 4, 34);
    const { w, he, all } = three(at(0, 0, 7), 0, [solid(box3(-0.75, 0, 33.25, 0.75, 4, 34.75))]);
    wound(all);
    // (as if freshly hit, all three, until the line stands: a man would let go before him otherwise, which he may)
    for (const a of all) {
      peek(a).letGoKept = Infinity;
      alertOn(w, a);
    }
    expect(until(w, () => he.pos.z > 22, 60, ahead(he, 7), undefined, 7)).toBe(true);
    // he goes to the foot of the block, and up
    const p = { ...w.player.pos };
    const foot = at(0, 0, 32.5);
    until(w, () => distXZ(p, foot) < 0.2, 10, () => {
      const l = Math.max(distXZ(p, foot), 1e-6);
      const s = Math.min(9 * DT, l) / l;
      p.x += (foot.x - p.x) * s;
      p.z += (foot.z - p.z) * s;
      return p;
    });
    let stood = 0;
    const line = () => he.besieged() !== null && all.every((a) => distXZ(a.pos, top) > 8.5 && distXZ(a.pos, POSTS[a.id]) > 20 && peek(a).action === 'none');
    expect(until(w, () => stood > 120, 30, () => top, () => (stood = line() ? stood + 1 : 0))).toBe(true);
    expect(he.view().guard).toBe('deflect');
    for (const a of all) expect(going(a)).toBe(false);
    for (const a of all) peek(a).letGoKept = -Infinity;
    step(w, top);
    for (const a of all) expect(going(a), `${a.id}`).toBe(true);
    expect(he.besieged()).toBeNull();
    expect(peek(he).siege).toBeNull();
    expect(he.view().guard).toBe('open');
    expect(until(w, () => allHome(all), 60 + NINJA.searchTime, () => top, () => {
      for (const a of all) if (!backAt(a, POSTS[a.id])) expect(going(a), `${a.id}`).toBe(true);
    })).toBe(true);
    step(w, top); // (whole on his first step unaware)
    for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
  });

  it('a man within the gap when he lets go fights on, and follows him home later', () => {
    const { w, he, all } = three(at(0, 0, 60), 0);
    const [near, other] = [901, 902].map((id) => all.find((a) => a.id === id)!);
    wound(all);
    Object.assign(he.pos, at(0, 0, 25));
    Object.assign(other.pos, at(2, 0, 25));
    Object.assign(near.pos, at(0, 0, 31));
    const stand = at(0, 0, 36);
    step(w, stand);
    for (const a of all) alertOn(w, a);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, stand);
    expect([going(he), going(other), going(near)]).toEqual([true, true, false]);
    until(w, () => false, 3, () => stand, () => expect(near.awareness()).toBe('alert'));
    let z = stand.z;
    const run = () => at(0, 0, (z = Math.min(150, z + 9 * DT)));
    expect(until(w, () => going(near), 20, run, undefined, 9)).toBe(true);
    expect(until(w, () => allHome(all), 60 + NINJA.searchTime, run)).toBe(true);
    step(w, run()); // (whole on his first step unaware)
    for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
  });

  /** All of them 25 m out, alert, the player 12 m on. */
  function out(all: BanditActor[], w: W): Vec3 {
    const p = at(0, 0, 37);
    for (const a of all) Object.assign(a.pos, at(POSTS[a.id].x, 0, 25));
    step(w, p);
    for (const a of all) alertOn(w, a);
    return p;
  }

  it(`home, the player really gone: each searches at his post, wounded, for ${NINJA.searchTime} s; then he is unaware and whole`, () => {
    const { w, he, all } = three(at(0, 0, 60), 0);
    wound(all);
    const p = out(all, w);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, p);
    for (const a of all) expect(going(a), `${a.id}`).toBe(true);
    const came = new Map<number, number>(), done = new Map<number, number>();
    until(w, () => done.size === all.length, 60, () => at(0, 0, 150), () => {
      for (const a of all) {
        if (done.has(a.id)) continue;
        if (!came.has(a.id) && !going(a)) came.set(a.id, w.sim.time);
        if (atHome(a, POSTS[a.id]) && whole(a)) done.set(a.id, w.sim.time);
        else expect(whole(a), `${a.id} whole while ${a.awareness()}`).toBe(false);
      }
    });
    const took = all.map((a) => done.get(a.id)! - came.get(a.id)!);
    console.log(`[gone] from home to unaware and whole: ${all.map((a, i) => `${a.id} ${took[i].toFixed(2)} s`).join(', ')}`);
    for (const t of took) {
      expect(t).toBeGreaterThan(NINJA.searchTime - 0.1);
      expect(t).toBeLessThan(NINJA.searchTime + 1);
    }
  });

  it('a thrower on a block 4 m high, 9 m from the lieutenant and 25 m from his post, a throw every 2.5 s for 30 s: he never turns round, and after the first at most one lands', () => {
    const top = at(0, 4, 34);
    const w = setup([spawn(900, POSTS[900], 0, FIELD, 'lieutenant')], at(0, 0, 60), road([solid(box3(-0.75, 0, 33.25, 0.75, 4, 34.75))]));
    step(w, at(0, 0, 60));
    const he = w.bandits()[0];
    Object.assign(he.pos, at(0, 0, 25));
    step(w, top);
    alertOn(w, he);
    const landed: boolean[] = [];
    let turnedRound = Infinity;
    for (let i = 0; i < 30 * 60; i++) {
      if (i % 150 === 0) landed.push(hurl(w, he).applied);
      step(w, top);
      if (going(he)) turnedRound = Math.min(turnedRound, i * DT);
    }
    console.log(`[perch] ${landed.length} throws, landed ${landed.map((l) => (l ? 'x' : '.')).join('')}; he turns round ${turnedRound === Infinity ? 'never' : `after ${turnedRound.toFixed(1)} s`}`);
    expect(turnedRound).toBe(Infinity);
    expect(landed.slice(1).filter(Boolean).length).toBeLessThanOrEqual(1);
  });

  it('besieged from a block 2.5 m high, more than 20 m from their posts, the player silent for 60 s: neither man goes home; when he has run off, all do', () => {
    const top = at(0, 2.5, 34);
    const { w, he, men, all } = three(at(0, 0, 60), 0, [solid(box3(-0.75, 0, 33.25, 0.75, 2.5, 34.75))]);
    wound(all);
    // (he within 8 m of the player, so that he does not let go himself; they, behind him, farther off)
    Object.assign(he.pos, at(0, 0, 26.2));
    Object.assign(men[0].pos, at(-1.5, 0, 24.5));
    Object.assign(men[1].pos, at(1.5, 0, 24.5));
    step(w, top);
    for (const a of all) alertOn(w, a);
    let sieged = 0, beyond = 0, first = Infinity;
    const N = 60 * 60;
    for (let i = 0; i < N; i++) {
      step(w, top);
      if (he.besieged()) sieged++;
      if (men.some((m) => distXZ(m.pos, top) > FIELD.letGo.gap && distXZ(m.pos, POSTS[m.id]) > FIELD.letGo.post)) beyond++;
      if (men.some(going)) first = Math.min(first, i * DT);
    }
    console.log(`[siege] besieged ${(sieged * DT).toFixed(1)} of 60 s, a man past both distances for ${(beyond * DT).toFixed(1)} s; a man goes home ${first === Infinity ? 'never' : `after ${first.toFixed(1)} s`}`);
    expect(first).toBe(Infinity);
    expect(beyond * DT, 'the row asks something').toBeGreaterThan(BANDIT_AI.letGoAfter);
    expect(sieged / N).toBeGreaterThan(0.9);
    let z = 36;
    const run = () => at(3, 0, (z = Math.min(150, z + 9 * DT)));
    expect(until(w, () => allHome(all), 90, run, undefined, 9)).toBe(true);
    step(w, run());
    for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
  });

  // A GAP OF 6 m (the Mechanics Lead weighs it against 8): he stands 7 m and more before a perch, so he leaves one beyond his 20 m. That is only safe if it gives the player nothing.
  const UP = [[6, 2.5], [8, 4]].flatMap(([gap, h]) => (['silent', 'throws as he turns to leave', 'throws every 2.5 s'] as const).map((how) => [gap, h, how] as const));
  it.each(UP)('gap %s m, a player on a block %s m high beyond their 20 m, 60 s, %s: he is never worn down, and the men do not walk to and fro', (gap, h, how) => {
    const top = at(0, h, 34);
    const { w, he, men, all } = three(at(0, 0, 60), 0, [solid(box3(-0.75, 0, 33.25, 0.75, h, 34.75))], { letGo: { post: 20, gap } });
    wound(all);
    Object.assign(he.pos, at(0, 0, 26.2));
    Object.assign(men[0].pos, at(-1.5, 0, 24.5));
    Object.assign(men[1].pos, at(1.5, 0, 24.5));
    step(w, top);
    for (const a of all) alertOn(w, a);
    const trips = new Map(all.map((a) => [a.id, 0])), was = new Map(all.map((a) => [a.id, false])), back = new Map(all.map((a) => [a.id, 0]));
    let [lost, hp, next, landed, turned, sieged, home] = [0, he.hp(), 0, 0, 0, 0, Infinity];
    for (let i = 0; i < 60 * 60; i++) {
      const t = i * DT, leaves = going(he) && !was.get(900);
      if (t >= next && (how === 'throws every 2.5 s' || (how === 'throws as he turns to leave' && leaves))) {
        next = t + COMBAT.shurikenRegen;
        hurl(w, he).applied ? landed++ : turned++;
        lost += Math.max(0, hp - he.hp());
      }
      hp = he.hp();
      for (const a of all) {
        const g = going(a);
        if (g && !was.get(a.id)) trips.set(a.id, trips.get(a.id)! + 1);
        // (called back: alert again after he had set out for home)
        if (!g && was.get(a.id) && a.awareness() === 'alert') back.set(a.id, back.get(a.id)! + 1);
        was.set(a.id, g);
      }
      step(w, top);
      if (he.besieged()) sieged++;
      if (home === Infinity && allHome(all)) home = t;
    }
    const n = (m: Map<number, number>) => [...m.values()].join(' / ');
    console.log(`[perch gap ${gap}, ${h} m high] ${how}: besieged ${(sieged * DT).toFixed(0)} s, all home ${home === Infinity ? 'never' : `after ${home.toFixed(1)} s`}; set out for home (he / his men) ${n(trips)}, called back ${n(back)}; ${landed} stars landed, ${turned} glanced off, ${lost} health lost, now ${all.map((a) => `${a.hp()} of ${a.maxHp()}, ${distXZ(a.pos, POSTS[a.id]).toFixed(0)} m from his post, ${a.awareness()}`).join(' | ')}`);
    expect(he.alive()).toBe(true);
    expect(lost).toBeLessThanOrEqual(8);
    for (const m of men) expect(trips.get(m.id), `${m.id} sets out for home`).toBeLessThanOrEqual(1);
    if (how === 'silent') {
      expect(home).toBeLessThan(60);
      for (const a of all) expect(whole(a), `${a.id}`).toBe(true);
    }
  });

  it.each([[6, 2.5], [8, 4]] as const)('gap %s m, block %s m high: a throw from up there keeps him only as long as its reason does', (gap, h) => {
    // (a wall 12 m long that goes on as high ground: the player throws from its near end)
    const start = () => {
      const s = three(at(0, 0, 60), 0, [solid(box3(-0.75, 0, 33.25, 12, h, 34.75)), solid(box3(12, 0, 30, 40, h, 60))], { letGo: { post: 20, gap } });
      wound(s.all);
      Object.assign(s.he.pos, at(0, 0, 26.2));
      Object.assign(s.men[0].pos, at(-1.5, 0, 24.5));
      Object.assign(s.men[1].pos, at(1.5, 0, 24.5));
      const top = at(0, h, 34);
      step(s.w, top);
      for (const a of s.all) alertOn(s.w, a);
      hurl(s.w, s.he);
      until(s.w, () => false, 15, () => top);
      expect(going(s.he), 'thrown at from up there: he stays').toBe(false);
      expect(s.he.awareness()).toBe('alert');
      return { ...s, top };
    };
    // he climbs down, 2 m before him: he is attacked
    const a = start();
    const tells = () => a.w.events('enemyTelegraph', (e) => e.enemyId === 900).length, had = tells();
    const down = at(a.he.pos.x, 0, a.he.pos.z + 2);
    let t = 0;
    for (; t < 6 && tells() === had; t += DT) step(a.w, down);
    // he walks 5 m along the wall, or away over the high ground, and does nothing more: he is let go
    const left = [at(5, h, 34), at(30, h, 45)].map((to) => {
      const s = start();
      let x = s.top.x, z = s.top.z, home = Infinity;
      for (let i = 0; i < 60 * 60 && home === Infinity; i++) {
        const l = Math.hypot(to.x - x, to.z - z), m = Math.min(l, 5 * DT);
        if (l > 0.01) [x, z] = [x + ((to.x - x) / l) * m, z + ((to.z - z) / l) * m];
        step(s.w, at(x, h, z));
        if (allHome(s.all)) home = i * DT;
      }
      step(s.w, at(x, h, z));
      return { home, whole: s.all.every(whole) };
    });
    console.log(`[hold ends] gap ${gap}, ${h} m high: down before him, he attacks after ${t.toFixed(1)} s; 5 m along the wall: home after ${left[0].home.toFixed(1)} s; away over high ground: home after ${left[1].home.toFixed(1)} s`);
    expect(t).toBeLessThan(3);
    for (const l of left) {
      expect(l.home).toBeLessThan(60);
      expect(l.whole).toBe(true);
    }
  });

  it.each(['gone before it strikes', 'gone and back within the 4 s'] as const)('a throw from up there, the player %s: it holds nobody, all go home', (how) => {
    const s = three(at(0, 0, 60), 0, [solid(box3(-0.75, 0, 33.25, 12, 2.5, 34.75))], { letGo: { post: 20, gap: 6 } });
    Object.assign(s.he.pos, at(0, 0, 26.2));
    Object.assign(s.men[0].pos, at(-1.5, 0, 24.5));
    Object.assign(s.men[1].pos, at(1.5, 0, 24.5));
    const top = at(0, 2.5, 34), away = at(4.2, 2.5, 34);
    const gone = how === 'gone before it strikes';
    step(s.w, gone ? away : top);
    for (const a of s.all) alertOn(s.w, a);
    deliverHit(s.w.ctx(), s.he, { ...makeHit(s.w.player, s.he, { kind: 'shuriken', damage: COMBAT.shurikenDamage, knockback: 0 }), thrownFrom: at(0, 3.6, 34) } as never);
    let left = Infinity;
    for (let i = 0; i < 9 * 60 && left === Infinity; i++) {
      step(s.w, gone || (i > 30 && i < 90) ? away : top);
      if (going(s.he)) left = i * DT;
    }
    console.log(`[perch] thrown from up there, ${how}: he turns for home after ${left.toFixed(1)} s`);
    expect(left).toBeLessThan(BANDIT_AI.letGoHit + 2.5);
  });

  it('gap 6 m, followed home 7 m behind: never unaware with the player in sight, he sees him; 20 of 20', () => {
    const saw: number[] = [];
    let unaware = 0;
    for (let k = 0; k < 20; k++) {
      const x = (k % 5) - 2, w = setup([spawn(301 + k, at(x, 0, 0), k < 10 ? 0 : PI, { letGo: { post: 20, gap: 6 } })], at(x, 0, 60), road());
      step(w, at(x, 0, 60));
      const b = w.bandits()[0];
      Object.assign(b.pos, at(x, 0, 24 + k * 0.5));
      step(w, ahead(b, 9)());
      alertOn(w, b);
      peek(b).letGoT = BANDIT_AI.letGoAfter;
      step(w, ahead(b, 9)());
      expect(going(b)).toBe(true);
      // (behind him, 7 m off, all the way; then he stays 6.5 m from his post)
      until(w, () => distXZ(b.pos, at(x, 0, 0)) < 0.5, 60, ahead(b, 7), () => void (b.awareness() === 'unaware' && unaware++));
      const t0 = w.sim.time;
      let first = Infinity;
      until(w, () => false, 10, () => at(x, 0, 6.5), () => {
        if (b.awareness() === 'unaware') unaware++;
        if (b.awareness() === 'alert') first = Math.min(first, w.sim.time - t0);
      });
      saw.push(first);
    }
    console.log(`[followed 6 m] he sees his pursuer after ${saw.map((s) => s.toFixed(1)).join(' ')} s; unaware for ${unaware} steps in all`);
    expect(unaware).toBe(0);
    for (const s of saw) expect(s).toBeLessThan(NINJA.searchTime);
  });

  it('the player dies in the middle of the fight: they go home and are whole again there; a camp without the field keeps its wounds', () => {
    const scene = (extra: Parameters<typeof spawn>[3]) => {
      const w = setup([spawn(900, POSTS[900], 0, extra, 'lieutenant'), spawn(901, POSTS[901], 0, extra), spawn(902, POSTS[902], 0, extra)], at(0, 0, 60), road());
      step(w, at(0, 0, 60));
      const all = w.bandits();
      for (const a of all) Object.assign(a.pos, at(POSTS[a.id].x, 0, 25));
      step(w, at(0, 0, 30));
      wound(all);
      for (const a of all) alertOn(w, a);
      until(w, () => false, 1, () => at(0, 0, 30));
      for (const a of all) expect(a.awareness()).toBe('alert');
      w.player.health.invuln = 0;
      deliverHit(w.ctx(), w.player, makeHit({ id: 999, pos: at(0, 0, 28) }, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
      expect(w.player.alive()).toBe(false);
      // (he comes back where he began, 60 m from their posts, and stays there)
      for (let i = 0; i < 60 * 60 && !allHome(all); i++) w.step();
      expect(allHome(all)).toBe(true);
      w.run(1);
      return all.map((a) => a.maxHp() - a.hp());
    };
    const withField = scene(FIELD), without = scene({});
    console.log(`[his death] health missing at home: with the field ${withField.join(' / ')}, without ${without.join(' / ')}`);
    expect(withField).toEqual([0, 0, 0]);
    expect(without).toEqual([20, 20, 20]);
  });

  it('the field is each man\'s own: one without it does not turn round with his lieutenant', () => {
    const w = setup([spawn(900, POSTS[900], 0, FIELD, 'lieutenant'), spawn(901, POSTS[901], 0), spawn(902, POSTS[902], 0, FIELD)], at(0, 0, 60), road());
    step(w, at(0, 0, 60));
    const all = w.bandits();
    const [he, plain, own] = [900, 901, 902].map((id) => all.find((a) => a.id === id)!);
    const p = out(all, w);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, p);
    expect([going(he), going(plain), going(own)]).toEqual([true, false, true]);
    until(w, () => false, 3, () => p, () => {
      expect(going(plain)).toBe(false);
      expect(plain.awareness()).toBe('alert');
    });
    console.log(`[his own] 3 s later: ${all.map((a) => `${a.id} ${a.awareness()} ${distXZ(a.pos, POSTS[a.id]).toFixed(1)} m from his post`).join(', ')}`);
  });

  it('their lieutenant dead: the men let go and go home all the same, and stay wounded there', () => {
    const { w, he, men } = three(at(0, 0, 60), 0);
    he.health.damage(1000);
    (he as unknown as { die(silent: boolean, hit: null): void }).die(true, null);
    for (const m of men) m.ignoreBodies(w.ctx()); // (his body lies between their posts)
    wound(men);
    const p = out(men, w);
    for (const m of men) peek(m).letGoT = BANDIT_AI.letGoAfter;
    step(w, p);
    for (const m of men) expect(going(m), `${m.id}`).toBe(true);
    expect(until(w, () => allHome(men), 60, () => at(0, 0, 150))).toBe(true);
    until(w, () => false, 1, () => at(0, 0, 150));
    console.log(`[no leader] home: ${men.map((m) => `${m.id} ${m.hp()} of ${m.maxHp()}`).join(', ')}`);
    for (const m of men) expect(m.hp()).toBe(BANDIT.hp - 20);
  });

  it('the lieutenant lets go: a man of his who is unaware and away from his post is left alone', () => {
    const { w, he, men } = three(at(0, 0, 60), 0);
    Object.assign(men[0].pos, at(POSTS[men[0].id].x, 0, 6));
    Object.assign(he.pos, at(0, 0, 30));
    step(w, at(0, 0, 42));
    alertOn(w, he);
    expect(men[0].awareness()).toBe('unaware');
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, at(0, 0, 42));
    expect(going(he)).toBe(true);
    expect([going(men[0]), men[0].awareness()]).toEqual([false, 'unaware']);
  });

  it('a man still in his swing when he lets go finishes it and follows, though he is nearer than 20 m to his own post', () => {
    const { w, he, all } = three(at(0, 0, 60), 0);
    const man = all.find((a) => a.id === 901)!;
    Object.assign(he.pos, at(0, 0, 25));
    Object.assign(man.pos, at(-2, 0, 15));
    const stand = at(0, 0, 36);
    step(w, stand);
    for (const a of all) alertOn(w, a);
    expect(man.debugStartSwing(w.ctx())).toBe(true);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, stand);
    expect([going(he), going(man), peek(man).action]).toEqual([true, false, 'windup']);
    const t0 = w.sim.time;
    expect(until(w, () => going(man), 2, () => stand)).toBe(true);
    expect(w.sim.time - t0).toBeGreaterThan(BANDIT.swing.telegraph + BANDIT.swing.active + BANDIT.swing.recover - 0.1);
  });

  it('but the call is void once his lieutenant fights again: struck on his way, he stays, and so does the man after his swing', () => {
    const { w, he, all } = three(at(0, 0, 60), 0);
    const man = all.find((a) => a.id === 901)!;
    Object.assign(he.pos, at(0, 0, 25));
    Object.assign(man.pos, at(-2, 0, 15));
    const stand = at(0, 0, 36);
    step(w, stand);
    for (const a of all) alertOn(w, a);
    expect(man.debugStartSwing(w.ctx())).toBe(true);
    peek(he).letGoT = BANDIT_AI.letGoAfter;
    step(w, stand);
    expect([going(he), going(man), peek(man).action]).toEqual([true, false, 'windup']);
    expect(hurl(w, he).applied).toBe(true);
    expect(he.awareness()).toBe('alert');
    let left = Infinity;
    const t0 = w.sim.time;
    until(w, () => false, 3, () => stand, () => {
      if (going(man)) left = Math.min(left, w.sim.time - t0);
      expect(going(he)).toBe(false);
    });
    console.log(`[void call] the man goes home ${left === Infinity ? 'never' : `after ${left.toFixed(2)} s, ${distXZ(man.pos, POSTS[901]).toFixed(1)} m from his post`}`);
    expect(left).toBe(Infinity);
  });
});
