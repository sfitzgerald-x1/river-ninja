// Enemies v4 (plan §11.3): reactions to the player's new base moves — the SLIDE ATTACK's leg cut ('legSweep': a blade is
// knocked down per shared KNOCKDOWN) and the SPRINT ATTACK ('sprintSlash': a push along the attacker's heading) — and
// PHASE (an untargetable, phased player: lost like a broken line of sight; a phased attacker may assassinate).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EnemySpawn, HitKind, Level, Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, boxesOverlap as boxesOverlapT, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { KNOCKDOWN, LAUNCH, NINJA } from '../shared/tuning';
import { NINJA_AI, NinjaActor, Squad, squadFor } from './index';
import { slashReach, TACTICS } from './tactics';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';
import { createBandit } from '../bandit';
import { buildAscent, buildJourney } from '../../world/ascent';
// trace hash of the UNCHANGED group-300 case, recorded on main 8c1412f5 (before the alert fix)
const PIN_300 = 'daa41d51';
import { stubShuriken } from '../shared/testing/stubs';
import type { Action } from '../../core/contract';

const PI = Math.PI;
type W = ReturnType<typeof setup>;
const base = { ...TACTICS };
afterEach(() => Object.assign(TACTICS, base));
const LOG = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.V4_LOG === '1';

const kindOf = (k: 'legSweep' | 'sprintSlash'): HitKind => k;
const legCut = (w: W, n: NinjaActor, damage = 8) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: kindOf('legSweep'), damage, knockback: 0 }));
/** A sprint slash whose knockback points along +dir at `speed` m/s (the attacker's heading). */
const sprintSlash = (w: W, n: NinjaActor, dir: Vec3, speed = 9, damage = 12) => {
  const h = makeHit(w.player, n, { kind: kindOf('sprintSlash'), damage, knockback: 0 });
  h.knockback = { x: dir.x * speed, y: 0, z: dir.z * speed };
  return deliverHit(w.ctx(), n, h);
};
const swipe = (w: W, n: NinjaActor, heavy = false) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 3, heavy }));

/** One alerted blade 1.8 m in front of the stub player, stepped to `frac` of its slash telegraph. */
function windupAt(frac: number, level = flatLevel()) {
  const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), level);
  w.run(0.05);
  const n = w.ninjas[0];
  n.notice(w.ctx(), w.player.pos, 'group');
  for (let i = 0; i < 600 && n.debug().action !== 'windup'; i++) {
    w.player.health.invuln = 5;
    w.step();
  }
  expect(n.debug().action).toBe('windup');
  w.run(frac * NINJA.slashTelegraph - 1 / 60, emptyInput(), () => (w.player.health.invuln = 5));
  return { w, n };
}
/** Frames spent in each action until it is none again (max `s` seconds). */
function phases(w: W, n: NinjaActor, s = 2) {
  const f: Record<string, number> = {};
  const anims = new Set<string>();
  w.run(s, emptyInput(), () => {
    w.player.health.invuln = 5;
    f[n.debug().action] = (f[n.debug().action] ?? 0) + 1;
    anims.add(n.view().anim);
  });
  return { f, anims };
}

// ---------------------------------------------------------------------------------------------- E2a leg cut
describe('E2a — slide attack leg cut (legSweep): KNOCKDOWN', () => {
  it('a COMMITTED wind-up is cancelled: down KNOCKDOWN.down (anim knockdown), getUp KNOCKDOWN.getUp, no slash, reservation + token released', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.1);
    expect(n.committedWindup()).toBe(true);
    const sq = squadFor(w.sim.physics, n.groupId);
    expect(sq.melee.has(n.id)).toBe(true);
    const hp = n.health.hp;
    legCut(w, n);
    expect(n.health.hp).toBe(hp - 8);
    expect(n.debug().action).toBe('down');
    expect(n.view().telegraph).toBeUndefined();
    expect(sq.melee.has(n.id)).toBe(false);
    expect(sq.canSlash(999, w.sim.time + NINJA.slashTelegraph)).toBe(true); // its reservation is gone
    const swipes0 = w.events('swipe').length;
    const { f, anims } = phases(w, n, KNOCKDOWN.down + KNOCKDOWN.getUp + 0.05);
    expect(Math.abs(f.down - Math.round(KNOCKDOWN.down * 60))).toBeLessThanOrEqual(1);
    expect(Math.abs(f.getUp - Math.round(KNOCKDOWN.getUp * 60))).toBeLessThanOrEqual(1);
    expect(anims.has('knockdown')).toBe(true);
    expect(anims.has('getUp')).toBe(true);
    expect(w.events('swipe').length).toBe(swipes0);
  });
  it('down: further hits (light, heavy, another leg cut) deal damage but never extend, restart or flinch it', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    legCut(w, n, 1);
    const hp = n.health.hp;
    let downFrames = 0;
    for (let i = 0; i < 200 && n.isDown(); i++) {
      if (i === 5) swipe(w, n);
      if (i === 10) swipe(w, n, true);
      if (i === 15) legCut(w, n, 1);
      if (i === 50) swipe(w, n, true); // during the get-up
      w.player.health.invuln = 5;
      w.step();
      downFrames++;
    }
    expect(n.health.hp).toBe(hp - 4);
    expect(Math.abs(downFrames - Math.round((KNOCKDOWN.down + KNOCKDOWN.getUp) * 60))).toBeLessThanOrEqual(2);
    expect(n.debug().action).not.toBe('stagger');
  });
  it('immunity: within KNOCKDOWN.immunity after getting up a leg cut is an ordinary light hit; after it, a knockdown again', () => {
    const w = setup([spawn(900, at(0, 0, 2.5), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    legCut(w, n, 1);
    w.run(KNOCKDOWN.down + KNOCKDOWN.getUp + 0.1, emptyInput(), () => (w.player.health.invuln = 5));
    expect(n.isDown()).toBe(false);
    legCut(w, n, 1);
    expect(n.isDown()).toBe(false);
    expect(['hurt', 'windup', 'strike', 'recover', 'none']).toContain(n.debug().action);
    w.run(KNOCKDOWN.immunity, emptyInput(), () => (w.player.health.invuln = 5));
    legCut(w, n, 1);
    expect(n.debug().action).toBe('down');
  });
  it('a downed blade: seated hit-box height, not assassinable, skipped for tokens and ring slots, and mates yield to it', () => {
    const ids = [900, 901, 902, 903];
    const w = setup(ids.map((id, k) => spawn(id, at(Math.sin(k * 1.4) * 3, 0, 3 + Math.cos(k * 1.4) * 3), PI, { groupId: 3 })), at(0, 0, 0), flatLevel());
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    w.run(1.5, emptyInput(), () => (w.player.health.invuln = 5));
    const sq = squadFor(w.sim.physics, 3);
    const n = w.ninjas.find((m) => sq.melee.has(m.id)) ?? w.ninjas[0];
    legCut(w, n, 1);
    expect(n.bounds().max.y - n.bounds().min.y).toBeCloseTo(NINJA_AI.seatedHeight, 5);
    w.player['sneaking'] = true;
    expect(n.canBeAssassinatedBy(w.player)).toBe(false);
    let minGap = Infinity;
    w.run(KNOCKDOWN.down, emptyInput(), () => {
      w.player.health.invuln = 5;
      expect(sq.melee.has(n.id) || sq.throwers.has(n.id) || sq.ringers.has(n.id) || sq.climbers.has(n.id)).toBe(false);
      for (const m of w.ninjas) if (m !== n && m.alive()) minGap = Math.min(minGap, distXZ(m.pos, n.pos));
    });
    expect(minGap).toBeGreaterThanOrEqual(2 * 0.35 - 0.15);
  });
  it('a climber hit by a leg cut is knocked off (falls) like by any hit — no knockdown on the wall', () => {
    const house: Solid[] = [solid(box3(-4, 0, -3, 4, 3.6, 3), 'plaster'), { ...solid(box3(-4.6, 3.6, -3.6, 4.6, 4.1, 3.6), 'roof'), tag: 'roof' }];
    const w = setup([spawn(900, at(0, 0, -10), 0)], at(0, 4.1, 0), flatLevel(house));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 900 && !['hang', 'mantle', 'climb'].includes(n.debug().action); i++) {
      w.player.health.invuln = 5;
      w.step();
    }
    legCut(w, n, 1);
    expect(n.debug().action).toBe('fall');
  });
});

// ---------------------------------------------------------------------------------------------- E2b push
describe('E2b — sprint attack (sprintSlash): a push along the attacker\'s heading', () => {
  const one = (extra: Solid[] = [], zones: Parameters<typeof flatLevel>[1] = []) => {
    const w = setup([spawn(900, at(0, 0, 3), PI)], at(0, 0, -6), flatLevel(extra, zones));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 9;
    return { w, n };
  };
  /** Furthest push displacement along +z, and the speed on the first step after the push ended (the brake). */
  const travel = (w: W, n: NinjaActor, s = 0.6) => {
    const p0 = { ...n.pos };
    let dz = 0;
    let end = -1;
    w.run(s, emptyInput(), () => {
      w.player.health.invuln = 5;
      expect(w.sim.physics.isFree(n.bounds())).toBe(true);
      dz = Math.max(dz, n.pos.z - p0.z);
      if (end < 0 && !n.pushInfo()) end = Math.abs(n.vel.z);
    });
    return { dz, end };
  };
  it('9 m/s → ≈ 1.8 m over TACTICS.pushTime, then it brakes; a light flinch', () => {
    const { w, n } = one();
    sprintSlash(w, n, { x: 0, y: 0, z: 1 });
    expect(n.debug().action).toBe('hurt');
    const r = travel(w, n);
    if (LOG) console.log(`[E2b] free push: ${r.dz.toFixed(3)} m, end speed ${r.end.toFixed(3)} m/s`);
    expect(r.dz).toBeGreaterThan(9 * TACTICS.pushPerSpeed - 0.1);
    expect(r.dz).toBeLessThan(9 * TACTICS.pushPerSpeed + 0.1);
    expect(r.end).toBeLessThan(1); // the last push step's residual speed; it brakes to rest on the next step
  });
  it('stops at a wall (collides, never inside it)', () => {
    const { w, n } = one([solid(box3(-5, 0, 4.2, 5, 3, 5))]);
    sprintSlash(w, n, { x: 0, y: 0, z: 1 });
    const r = travel(w, n);
    expect(n.pos.z).toBeLessThanOrEqual(4.2 - 0.35 + 0.02);
    expect(r.dz).toBeLessThan(1.2);
  });
  it('stops at the edge of deep water and of a kill volume (no ring-outs)', () => {
    for (const kind of ['deepWater', 'killVolume'] as const) {
      const { w, n } = one([], [zone(kind, box3(-5, -2, 4, 5, 0.5, 8))]);
      sprintSlash(w, n, { x: 0, y: 0, z: 1 });
      let inside = false;
      w.run(1, emptyInput(), () => {
        w.player.health.invuln = 5;
        inside ||= w.sim.physics.inZone(n.bounds(), kind);
      });
      expect(inside).toBe(false);
      expect(n.alive()).toBe(true);
    }
  });
  it('stops at a drop deeper than TACTICS.pushMaxDrop; a step down within it is taken', () => {
    // on a 3 m platform ending 1 m behind it: stays on top
    const hi = setup([spawn(900, at(0, 3, 3), PI)], at(0, 3, -6), flatLevel([solid(box3(-5, 0, -8, 5, 3, 4))]));
    hi.run(0.05);
    const a = hi.ninjas[0];
    a['backstepCd'] = 9;
    sprintSlash(hi, a, { x: 0, y: 0, z: 1 });
    hi.run(1, emptyInput(), () => (hi.player.health.invuln = 5));
    expect(a.pos.y).toBeGreaterThan(2.9);
    // a 1 m step: the push may carry it off
    const lo = setup([spawn(900, at(0, 1, 3), PI)], at(0, 1, -6), flatLevel([solid(box3(-5, 0, -8, 5, 1, 3.5))]));
    lo.run(0.05);
    const b = lo.ninjas[0];
    b['backstepCd'] = 9;
    sprintSlash(lo, b, { x: 0, y: 0, z: 1 });
    lo.run(1, emptyInput(), () => (lo.player.health.invuln = 5));
    expect(b.pos.z).toBeGreaterThan(4);
  });
  it('a COMMITTED wind-up is pushed but its strike continues (measured: does it still reach the player?)', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.1);
    const hp0 = w.player.health.hp;
    sprintSlash(w, n, { x: 0, y: 0, z: 1 });
    expect(n.debug().action).toBe('windup');
    let struck = false;
    let distAtStrike = -1;
    w.run(1.2, emptyInput(), () => {
      if (!struck && n.debug().action === 'strike') {
        struck = true;
        distAtStrike = distXZ(n.pos, w.player.pos);
      }
    });
    const hit = w.player.health.hp < hp0;
    if (LOG) console.log(`[E2b] committed + push: strike at ${distAtStrike.toFixed(2)} m (slash reach ${slashReach().toFixed(2)} m) — player hit: ${hit}`);
    expect(struck).toBe(true);
    expect(distAtStrike).toBeGreaterThan(slashReach() - 0.3);
  });
});

// ---------------------------------------------------------------------------------------------- squad placeholders
describe('non-living squad PLACEHOLDER members (the archer\'s landing reservations) are skipped everywhere', () => {
  it('no body discovery, no token, no ring slot, no approach rank for a placeholder; the squad behaves as without it', () => {
    const run = (withPlaceholder: boolean) => {
      const w = setup([spawn(900, at(0, 0, 4), PI, { groupId: 9 }), spawn(901, at(2, 0, 4), PI, { groupId: 9 })], at(0, 0, 0), flatLevel());
      w.run(0.05);
      const sq = squadFor(w.sim.physics, 9);
      // a placeholder that even duck-types as a dead enemy with an unexpired corpse, right in view
      if (withPlaceholder) sq.join({ id: 1_000_001, pos: at(0, 0, 2), alive: () => false, faction: 'enemy', bounds: () => box3(-0.35, 0, 1.65, 0.35, 0.4, 2.35), notice: () => {}, corpseExpired: () => false } as unknown as Parameters<typeof sq.join>[0]);
      w.run(0.2);
      for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
      const trace: string[] = [];
      w.run(4, emptyInput(), () => {
        w.player.health.invuln = 5;
        expect(sq.melee.has(1_000_001) || sq.throwers.has(1_000_001) || sq.ringers.has(1_000_001) || sq.climbers.has(1_000_001)).toBe(false);
        trace.push(w.ninjas.map((n) => `${n.pos.x.toFixed(3)},${n.pos.z.toFixed(3)},${n.debug().role}`).join('|'));
      });
      return { trace, body: w.events('awareness', (p) => p.reason === 'body').length };
    };
    const a = run(false);
    const b = run(true);
    expect(b.body).toBe(0);
    expect(b.trace).toEqual(a.trace);
  });
});

// ---------------------------------------------------------------------------------------------- E3 phase
describe('E3 — PHASE: an untargetable, phased player (stub publishing the profile)', () => {
  /** From now on the stub publishes the phase profile (hidden, untargetable, phased, silent). */
  const phase = (w: W) => {
    const st = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...st(), hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
  };
  const alerted = (pos = at(0, 0, 6), yaw = PI) => {
    const w = setup([spawn(900, pos, yaw)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    w.run(0.3, emptyInput(), () => (w.player.health.invuln = 5));
    return { w, n };
  };
  it('an alert blade loses him like a broken line of sight: never learns his live position, searches the last perceived one; no throws', () => {
    const { w, n } = alerted(at(0, 0, 12));
    for (let i = 0; i < 60 && !n.debug().seen; i++) w.step();
    expect(n.debug().seen).toBe(true);
    const seenAt = { ...w.player.pos };
    phase(w);
    const tells0 = w.events('enemyTelegraph', (p) => p.enemyId === 900 && p.kind === 'throw').length;
    let searching = -1;
    let learnt = false;
    const t0 = w.sim.time;
    for (let i = 0; i < 60 * (NINJA.trackGrace + NINJA.loseSightTime + 1.5); i++) {
      w.player.pos.x += 0.06; // he walks away while phased: 3.6 m a second
      w.player.health.invuln = 5;
      w.step();
      const d = n.debug();
      expect(d.seen).toBe(false);
      if (d.lastKnown && distXZ(d.lastKnown, seenAt) > 0.2 + NINJA.trackGrace * 0.01) learnt = true;
      if (searching < 0 && n.awareness() === 'searching') searching = w.sim.time - t0;
    }
    if (LOG) console.log(`[E3] searching after ${searching.toFixed(2)} s (trackGrace + loseSightTime = ${(NINJA.trackGrace + NINJA.loseSightTime).toFixed(2)} s)`);
    expect(learnt).toBe(false);
    expect(searching).toBeGreaterThan(NINJA.trackGrace + NINJA.loseSightTime - 0.1);
    expect(searching).toBeLessThan(NINJA.trackGrace + NINJA.loseSightTime + 0.2);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === 900 && p.kind === 'throw').length).toBe(tells0);
    expect(w.events('throw', (p) => p.ownerId === 900).length).toBe(0);
  });
  it('a COMMITTED wind-up still swings where he was (the strike comes out toward his last perceived position)', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.1);
    const was = { ...w.player.pos };
    phase(w);
    for (let i = 0; i < 20; i++) w.player.pos.x += 0.15; // he slips 3 m aside while phased
    let struck = false;
    let yawAtStrike = 0;
    w.run(0.8, emptyInput(), () => {
      if (!struck && n.debug().action === 'strike') {
        struck = true;
        yawAtStrike = n.yaw;
      }
    });
    expect(struck).toBe(true);
    const toWas = Math.atan2(was.x - n.pos.x, was.z - n.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(yawAtStrike - toWas), Math.cos(yawAtStrike - toWas)))).toBeLessThan(0.35);
  });
  it('a phased attacker may assassinate an ALERT blade from behind (sneaking) or from above; unphased he may not', () => {
    const { w, n } = alerted(at(0, 0, 6), 0); // facing +z, away from the player behind it
    expect(n.awareness()).toBe('alert');
    w.player.pos.x = 0;
    w.player.pos.z = 6 - 1.1;
    w.player['sneaking'] = true;
    w.step(scriptedInput(['sneak']));
    w.player.pos.x = n.pos.x - Math.sin(n.yaw) * 1.1;
    w.player.pos.z = n.pos.z - Math.cos(n.yaw) * 1.1;
    expect(n.canBeAssassinatedBy(w.player)).toBe(false);
    phase(w);
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    // a phased attacker needs no crouch for the from-behind opening (shared rule)
    w.player['sneaking'] = false;
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    // above: feet 3 m over its head, right over it
    w.player.pos.x = n.pos.x;
    w.player.pos.z = n.pos.z;
    w.player.pos.y = n.bounds().max.y + 3;
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
  });
  it('bodies: a phased player is absent for the pursuer (landing occupancy, planning) and never kicks a hanging blade off', () => {
    const house: Solid[] = [solid(box3(-4, 0, -3, 4, 3.6, 3), 'plaster'), { ...solid(box3(-4.6, 3.6, -3.6, 4.6, 4.1, 3.6), 'roof'), tag: 'roof' }];
    const w = setup([spawn(900, at(0, 0, -6), 0)], at(0, 4.1, -2.9), flatLevel(house));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    // phased right on the landing above the column it climbs: it is not a body there
    phase(w);
    let hung = false;
    let kicked = false;
    let landed = false;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (n.debug().action === 'hang') hung = true;
      if (hung && n.debug().action === 'fall') kicked = true;
      if (n.view().grounded && n.pos.y > 4) landed = true;
    });
    expect(hung).toBe(true);
    expect(kicked).toBe(false);
    expect(landed).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- E5 intervals
describe('E5 — keyed interval reservations on the Squad (ranged attackers, no fake members)', () => {
  const sp = TACTICS.slashSpacing;
  const archer = (id: number) => ({ id, pos: at(0, 0, 0), alive: () => true });
  it('two intervals from one archer both block a blade\'s slash (within slashSpacing of either); outside them it may', () => {
    const sq = new Squad(80);
    sq.join(archer(500));
    sq.reserveInterval('a1', 500, 2.0, 2.2);
    sq.reserveInterval('a2', 500, 3.0, 3.1);
    expect(sq.canSlash(900, 2.1)).toBe(false);
    expect(sq.canSlash(900, 2.0 - sp + 0.01)).toBe(false);
    expect(sq.canSlash(900, 3.1 + sp - 0.01)).toBe(false);
    expect(sq.canSlash(900, 2.6)).toBe(true);
    expect(sq.canSlash(900, 3.5)).toBe(true);
    // never its own owner
    expect(sq.canSlash(500, 2.1)).toBe(true);
  });
  it('release, release-by-owner, expiry and the owner\'s death free them; the same key replaces', () => {
    const sq = new Squad(81);
    let alive = true;
    sq.join({ id: 500, pos: at(0, 0, 0), alive: () => alive });
    sq.reserveInterval('a', 500, 1, 1.1);
    sq.reserveInterval('a', 500, 5, 5.1); // replaces
    expect(sq.intervalCount()).toBe(1);
    expect(sq.canSlash(900, 1.05)).toBe(true);
    expect(sq.canSlash(900, 5.05)).toBe(false);
    sq.releaseInterval('a');
    expect(sq.canSlash(900, 5.05)).toBe(true);
    sq.reserveInterval('b', 500, 2, 2.1);
    sq.reserveInterval('c', 500, 3, 3.1);
    sq.releaseIntervalsOf(500);
    expect(sq.intervalCount()).toBe(0);
    sq.reserveInterval('d', 500, 2, 2.1);
    sq.tickIntervals(2.1 + sp + 0.01); // expired
    expect(sq.intervalCount()).toBe(0);
    sq.reserveInterval('e', 500, 9, 9.1);
    alive = false;
    sq.tickIntervals(3);
    expect(sq.intervalCount()).toBe(0);
  });
  it('0 leaked entries after 200 reserve / release cycles', () => {
    const sq = new Squad(82);
    sq.join(archer(500));
    for (let i = 0; i < 200; i++) {
      sq.reserveInterval(`k${i % 7}`, 500, i * 0.1, i * 0.1 + 0.05);
      sq.reserveInterval(`x${i}`, 500, i * 0.1, i * 0.1 + 0.05);
      sq.releaseInterval(`x${i}`);
      if (i % 3 === 0) sq.releaseInterval(`k${i % 7}`);
    }
    sq.releaseIntervalsOf(500);
    expect(sq.intervalCount()).toBe(0);
  });
  it('in a sim: a blade does not wind up a slash landing inside a live interval of another attacker', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI, { groupId: 83 })], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    const sq = squadFor(w.sim.physics, 83);
    sq.join(archer(501));
    // keep a window covering every landing in the next 2 s reserved by the "archer"
    sq.reserveInterval('volley', 501, w.sim.time, w.sim.time + 2 + NINJA.slashTelegraph);
    n.notice(w.ctx(), w.player.pos, 'group');
    let wound = -1;
    const t0 = w.sim.time;
    w.run(3.5, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (wound < 0 && n.debug().action === 'windup') wound = w.sim.time - t0;
    });
    expect(wound).toBeGreaterThan(2 - NINJA.slashTelegraph + sp - 0.05);
  });
});

// ---------------------------------------------------------------------------------------------- v4.1 review fixes
describe('v4.1 — review fixes (B1, B2, S1–S6)', () => {
  const diag = { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 };
  const gateCase = (kind: 'killVolume' | 'deepWater') => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 0, -9), flatLevel([], [zone(kind, box3(-1, -0.2, 0.5, -0.26, 2, 2))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 9;
    sprintSlash(w, n, diag, 9);
    // a gate closes across the push before the next tick: collision would slide the body along it into the zone
    w.sim.physics.setDynamicSolids([{ ...solid(box3(0.4, 0, -1, 0.6, 3, 2), 'wood'), tag: 'gate' }]);
    let inside = 0;
    w.run(1.5, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (n.alive() && w.sim.physics.inZone(n.bounds(), kind)) inside++;
    });
    return { inside, alive: n.alive() };
  };
  it('B1: a diagonal sprint push redirected by a gate closing mid-push never enters a kill volume (resolved pose validated)', () => {
    const r = gateCase('killVolume');
    expect(r.alive).toBe(true);
    expect(r.inside).toBe(0);
  });
  it('B1: … nor deep water', () => {
    const r = gateCase('deepWater');
    expect(r.inside).toBe(0);
  });
  it('B1: … nor off a 3 m edge: the gate-redirected slide would leave the support the push started on', () => {
    // a diagonal strip of platform (the push's own path is supported), a gate closing across +x: sliding along it in +z
    // would carry the body off the strip
    const level = flatLevel([solid(box3(-1, 0, -1, 1, 3, 0.6)), solid(box3(0.5, 0, 0.5, 3, 3, 3))]);
    const w = setup([spawn(900, at(0, 3, 0), 0)], at(-0.6, 3, -0.6), level);
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 9;
    sprintSlash(w, n, diag, 9);
    w.sim.physics.setDynamicSolids([{ ...solid(box3(0.4, 0, -1, 0.6, 5, 2), 'wood'), tag: 'gate' }]);
    let minY = Infinity;
    w.run(0.6, emptyInput(), () => {
      w.player.health.invuln = 5;
      minY = Math.min(minY, n.pos.y);
    });
    expect(minY).toBeGreaterThan(2.9);
  });
  it('B1: a blade on a 1.5 m-wide, 8 m-high wall-walk pushed at 9 and 14 m/s from 8 directions never leaves it', () => {
    for (const sp of [9, 14])
      for (let k = 0; k < 8; k++) {
        // the attacker on the wall-walk within the blade's hit-reveal range (else the blow's origin lies off the wall and
        // the blade would legitimately pursue down there)
        const w = setup([spawn(900, at(0, 8, 0), 0)], at(-3, 8, 0), flatLevel([solid(box3(-10, 0, -0.75, 10, 8, 0.75))]));
        w.run(0.05);
        const n = w.ninjas[0];
        n['backstepCd'] = 9;
        const a = (k * PI) / 4;
        sprintSlash(w, n, { x: Math.sin(a), y: 0, z: Math.cos(a) }, sp);
        let minY = Infinity;
        w.run(1.2, emptyInput(), () => {
          w.player.health.invuln = 5;
          minY = Math.min(minY, n.pos.y);
        });
        expect(minY, `speed ${sp}, direction ${k}`).toBeGreaterThan(7.9);
      }
  });
  it('B2: target loss, a respawn or a search during the knockdown never cancel it — both timers run, immunity follows', () => {
    for (const how of ['loss', 'respawn', 'search'] as const)
      for (const at0 of [0.2, KNOCKDOWN.down + 0.1]) {
        const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
        w.run(0.05);
        const n = w.ninjas[0];
        n.notice(w.ctx(), w.player.pos, 'group');
        legCut(w, n, 1);
        let frames = 0;
        let poked = false;
        for (let i = 0; i < 200 && n.isDown(); i++) {
          if (!poked && i >= Math.round(at0 * 60)) {
            poked = true;
            if (how === 'loss') w.sim.player = null;
            else if (how === 'respawn') w.sim.events.emit('playerRespawn', { pos: at(0, 0, 0) });
            else (n as unknown as { becomeSearching: (c: unknown) => void }).becomeSearching(w.ctx());
          }
          w.step();
          frames++;
        }
        expect(Math.abs(frames - Math.round((KNOCKDOWN.down + KNOCKDOWN.getUp) * 60)), `${how} @ ${at0}`).toBeLessThanOrEqual(2);
        expect(n['downImmunity'] as number).toBeGreaterThan(KNOCKDOWN.immunity - 0.1);
      }
  });
  it('S4a: an AIRBORNE blade takes a leg cut as a light hit (no knockdown in mid-air)', () => {
    const w = setup([spawn(900, at(0, 0, 2.5), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.pos.y = 0.184;
    n.vel.y = 3;
    n['grounded'] = false;
    legCut(w, n, 1);
    expect(n.isDown()).toBe(false);
  });
  it('S4b: a sprint hit on the LAST committed wind-up frame is not discarded — it composes with the strike lunge', () => {
    const run = (push: boolean) => {
      const w = setup([spawn(900, at(0, 0, 2.3), PI)], at(0, 0, 0), flatLevel());
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), w.player.pos, 'group');
      for (let i = 0; i < 600 && n.debug().action !== 'windup'; i++) {
        w.player.health.invuln = 5;
        w.step();
      }
      w.run(NINJA.slashTelegraph - 2 / 60, emptyInput(), () => (w.player.health.invuln = 5));
      expect(n.debug().action).toBe('windup');
      if (push) sprintSlash(w, n, { x: 0, y: 0, z: 1 }, 9);
      w.run(0.5, emptyInput(), () => (w.player.health.invuln = 5));
      return n.pos.z;
    };
    const plain = run(false);
    const pushed = run(true);
    if (LOG) console.log(`[S4b] blade z after the strike: no push ${plain.toFixed(2)} · pushed ${pushed.toFixed(2)}`);
    expect(pushed - plain).toBeGreaterThan(1);
  });
  it('S5a: an UNPERCEIVED 6.1 m displacement (phased) never triggers target loss; a perceived one still does', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.1);
    const st = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...st(), hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    w.player.pos.x += 6.1;
    w.step();
    expect(n.debug().action).toBe('windup');
    expect(n.awareness()).toBe('alert');
    // visible: a teleport between two PERCEIVED samples is still a target loss (the wind-up is cancelled)
    const v = windupAt(TACTICS.commitFrac + 0.1);
    expect(v.n.debug().seen).toBe(true);
    v.w.player.pos.z -= 6.5; // straight back along its line of sight: perceived before and after
    v.w.step();
    expect(v.n.debug().action).not.toBe('windup');
  });
  it('S5b: a blade that lost a phased player reacts as to a fresh detection before a new slash tell when he reappears', () => {
    // fresh detection at 1.8 m: first sight → first wind-up
    const f = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    let firstSeen = -1;
    let freshWind = -1;
    f.run(4, emptyInput(), () => {
      f.player.health.invuln = 5;
      const n = f.ninjas[0];
      if (firstSeen < 0 && n.awareness() === 'alert') firstSeen = f.sim.time;
      if (firstSeen >= 0 && freshWind < 0 && n.debug().action === 'windup') freshWind = f.sim.time - firstSeen;
    });
    // reappearance: alert, phased 2 s (lost), then visible again at the same spot
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const st = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...st(), hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    w.run(2, emptyInput(), () => (w.player.health.invuln = 5));
    expect(n.awareness()).toBe('alert'); // still alert: 2 s < trackGrace + loseSightTime
    w.player.stealth = st;
    const t0 = w.sim.time;
    let reWind = -1;
    w.run(3, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (reWind < 0 && n.debug().action === 'windup') reWind = w.sim.time - t0;
    });
    if (LOG) console.log(`[S5b] fresh alert → first tell ${freshWind.toFixed(2)} s · reappearance → first tell ${reWind.toFixed(2)} s`);
    expect(reWind).toBeGreaterThanOrEqual(NINJA_AI.alertFlourish - 1e-6);
    expect(reWind).toBeGreaterThanOrEqual(freshWind - 2 / 60);
  });
  it('S5b (v4.2): ordinary occlusion mid-fight (a dynamic wall for 1 s, the player NOT hidden) does not replay the reaction', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    w.run(1, emptyInput(), () => (w.player.health.invuln = 5));
    w.sim.physics.setDynamicSolids([{ ...solid(box3(-3, 0, 0.6, 3, 3, 0.8), 'wood'), tag: 'gate' }]);
    w.run(1, emptyInput(), () => (w.player.health.invuln = 5));
    expect(n.awareness()).toBe('alert');
    w.sim.physics.setDynamicSolids([]);
    let reacted = false;
    w.run(1.5, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (n.view().anim === 'alerted') reacted = true;
    });
    expect(reacted).toBe(false);
  });
  it('S6: interval expiry is self-contained — a squad with no blades expires and frees intervals without any tick', () => {
    const sq = new Squad(84);
    let alive = true;
    sq.join({ id: 600, pos: at(0, 0, 0), alive: () => alive });
    sq.reserveInterval('v1', 600, 1, 1.2, 0.5);
    sq.reserveInterval('v2', 600, 2, 2.2, 0.5);
    expect(sq.intervalCount(0.6)).toBe(2);
    expect(sq.canSlash(901, 1.1, 0.6)).toBe(false);
    expect(sq.intervalCount(1.2 + TACTICS.slashSpacing + 0.01)).toBe(1);
    alive = false;
    expect(sq.canSlash(901, 2.1, 1.6)).toBe(true);
    expect(sq.intervalCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------- v4.2 review fixes
describe('v4.2 — per-zone hazards, push preflight, progress-based end, the heavy-knockback ruling', () => {
  const pushVec = (w: W, n: NinjaActor, kb: Vec3) => {
    const h = makeHit(w.player, n, { kind: 'sprintSlash', damage: 1, knockback: 0 });
    h.knockback = { ...kb };
    return deliverHit(w.ctx(), n, h);
  };
  const startInWater = (second: 'killVolume' | 'deepWater') => {
    // the blade overlaps a deep-water box ending at x −0.313; a second hazard sits beside it
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 0, -9), flatLevel([], [zone('deepWater', box3(-3, -1, -3, -0.313, 0.5, 0.45)), zone(second, box3(-1, -0.2, 0.5, -0.26, 2, 2))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 9;
    pushVec(w, n, { x: 8.1, y: 0, z: 3.923 });
    w.sim.physics.setDynamicSolids([{ ...solid(box3(0.36, 0, -1, 0.56, 3, 2), 'wood'), tag: 'gate' }]);
    const second0 = box3(-1, -0.2, 0.5, -0.26, 2, 2);
    let entered = 0;
    w.run(1.2, emptyInput(), () => {
      w.player.health.invuln = 5;
      const b = n.bounds();
      if (n.alive() && b.max.x > second0.min.x && b.min.x < second0.max.x && b.max.z > second0.min.z && b.min.z < second0.max.z && b.min.y < second0.max.y) entered++;
    });
    return { entered, alive: n.alive() };
  };
  it('B1: starting in deep water does NOT switch off the guard for a kill volume beside it (gate-clipped push)', () => {
    const r = startInWater('killVolume');
    expect(r.alive).toBe(true);
    expect(r.entered).toBe(0);
  });
  it('B1: … nor for a second deep-water body', () => {
    expect(startInWater('deepWater').entered).toBe(0);
  });
  it('S1: a push carries a blade standing in water OUT toward dry ground', () => {
    const w = setup([spawn(900, at(-0.5, 0, 0), 0)], at(-8, 0, 0), flatLevel([], [zone('deepWater', box3(-6, -1, -3, 0, 0.5, 3))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 9;
    const x0 = n.pos.x;
    pushVec(w, n, { x: 9, y: 0, z: 0 });
    let maxX = x0;
    w.run(0.4, emptyInput(), () => {
      w.player.health.invuln = 5;
      maxX = Math.max(maxX, n.pos.x);
    });
    if (LOG) console.log(`[v4.2 S1] out of the water: ${(maxX - x0).toFixed(3)} m`);
    expect(maxX - x0).toBeGreaterThan(1);
  });
  it('S1: an AIRBORNE push 2.5 m above water topping out at 0.38 m travels as in clear air', () => {
    const run = (water: boolean) => {
      const w = setup([spawn(900, at(0, 0, 0), 0)], at(-8, 0, 0), flatLevel([], water ? [zone('deepWater', box3(-6, -1, -6, 6, 0.38, 6))] : []));
      w.run(0.05);
      const n = w.ninjas[0];
      n['backstepCd'] = 9;
      n.pos.y = 2.5;
      n.vel.y = 0;
      n['grounded'] = false;
      const x0 = n.pos.x;
      pushVec(w, n, { x: 9, y: 0, z: 0 });
      w.run(10 / 60, emptyInput(), () => (w.player.health.invuln = 5));
      return n.pos.x - x0;
    };
    const clear = run(false);
    const over = run(true);
    if (LOG) console.log(`[v4.2 S1] airborne push in 10 frames: clear air ${clear.toFixed(3)} m · over water ${over.toFixed(3)} m`);
    expect(over).toBeGreaterThan(clear - 0.05);
  });
  it('S3: a back-step blocked by a gate closing right after the hit ends within 2 frames of no progress (no stationary dodge)', () => {
    const w = setup([spawn(900, at(0, 0, 2), PI), spawn(901, at(3, 0, 6), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 3 }));
    expect(n.debug().action).toBe('backstep');
    w.sim.physics.setDynamicSolids([{ ...solid(box3(-3, 0, 2.36, 3, 3, 2.6), 'wood'), tag: 'gate' }]);
    let frames = 0;
    for (let i = 0; i < 30 && n.debug().action === 'backstep'; i++) {
      w.player.health.invuln = 5;
      w.step();
      frames++;
    }
    if (LOG) console.log(`[v4.2 S3] blocked back-step lasted ${frames} frames`);
    expect(frames).toBeLessThanOrEqual(4);
  });
  it('RULING: a HEAVY hit may knock a blade off a 3 m ledge onto dry ground; over deep water / a kill volume it stops at the edge', () => {
    const ledge = () => solid(box3(-5, 0, -5, 5, 3, 0.5));
    const run = (below: 'none' | 'deepWater' | 'killVolume') => {
      const w = setup([spawn(900, at(0, 3, 0), PI)], at(0, 3, -1.5), flatLevel([ledge()], below === 'none' ? [] : [zone(below, box3(-5, -1, 0.5, 5, 0.5, 6))]));
      w.run(0.05);
      const n = w.ninjas[0];
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 9, heavy: true }));
      let inZone = false;
      let minY = Infinity;
      w.run(1.5, emptyInput(), () => {
        w.player.health.invuln = 5;
        minY = Math.min(minY, n.pos.y);
        if (below !== 'none') inZone ||= w.sim.physics.inZone(n.bounds(), below);
      });
      return { y: minY, inZone, alive: n.alive() };
    };
    const dry = run('none');
    expect(dry.y).toBeLessThan(0.5); // knocked off onto the ground (it may climb back up afterwards)
    for (const k of ['deepWater', 'killVolume'] as const) {
      const r = run(k);
      expect(r.inZone, k).toBe(false);
      expect(r.alive, k).toBe(true);
      expect(r.y, k).toBeGreaterThan(2.9);
    }
  });
});

// --------------------------------------------------------------- v4.2: the REAL kit emits legSweep / sprintSlash
describe('v4.2 — real activation with the REAL player + combat kit (main PR #66)', () => {
  const RUN: Action[] = ['forward', 'sprint'];
  const realWorld = (extra: Solid[] = [], zones: Parameters<typeof flatLevel>[1] = []) => {
    // the blade waits far away (unaware, facing away), then is placed ahead of the moving player
    const w = setupReal([spawn(900, at(30, 0, 30), 0)], at(0, 0, -20), flatLevel(extra, zones), 0);
    w.run(0.2);
    return { w, n: w.ninjas[0] };
  };
  const hitsOf = (w: ReturnType<typeof setupReal>, kind: string) => w.events('hit').filter((e) => e.p.targetId === 900 && e.p.kind === kind);
  it('a real SLIDE ATTACK knocks a grounded blade down for KNOCKDOWN.down + getUp, then the immunity holds', () => {
    const { w, n } = realWorld();
    w.run(1.0, scriptedInput(RUN));
    w.step(scriptedInput([...RUN, 'sneak'], ['sneak']));
    for (let i = 0; i < 60 && !(w.player.motor.mode === 'slide' && w.player.motor.modeTime >= 0.12); i++) w.step(scriptedInput(['forward', 'sneak']));
    expect(w.player.motor.mode).toBe('slide');
    n.pos = { x: w.player.pos.x, y: 0, z: w.player.pos.z + 2.4 };
    n.vel = { x: 0, y: 0, z: 0 };
    w.step(scriptedInput(['forward', 'sneak'], ['attack']));
    let downAt = -1;
    let getUpAt = -1;
    let endAt = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < 120 && endAt < 0; i++) {
      w.step(scriptedInput(['forward', 'sneak'], [], i === 0 ? ['attack'] : []));
      const a = n.debug().action;
      if (a === 'down' && downAt < 0) downAt = w.sim.time - t0;
      if (a === 'getUp' && getUpAt < 0) getUpAt = w.sim.time - t0;
      if (getUpAt >= 0 && a !== 'getUp' && endAt < 0) endAt = w.sim.time - t0;
    }
    if (LOG) console.log(`[v4.2 real] slide: legSweep hits ${hitsOf(w, 'legSweep').length}, down from ${downAt.toFixed(3)} s, getUp from ${getUpAt.toFixed(3)} s, up at ${endAt.toFixed(3)} s`);
    expect(hitsOf(w, 'legSweep').length).toBe(1);
    expect(downAt).toBeGreaterThanOrEqual(0);
    expect(getUpAt - downAt).toBeCloseTo(KNOCKDOWN.down, 1);
    expect(endAt - getUpAt).toBeCloseTo(KNOCKDOWN.getUp, 1);
    // within the immunity, a second leg cut is a light hit
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'legSweep', damage: 1, knockback: 0 }));
    expect(n.debug().action).not.toBe('down');
  });
  it('a real SPRINT ATTACK pushes a blade along the attacker\'s heading by what its knockback implies (|kb| × TACTICS.pushPerSpeed, ± 15 %), grounded; over deep water it stops at the edge', () => {
    // (asserts what the RECEIVER owes for the knockback it actually got — the kit's number is combat's to tune)
    for (const water of [false, true]) {
      const { w, n } = realWorld([], water ? [zone('deepWater', box3(-6, -1, -8.6, 6, 0.5, 4))] : []);
      w.run(0.6, scriptedInput(RUN));
      const zb = w.player.pos.z + 4.2;
      n.pos = { x: w.player.pos.x, y: 0, z: zb }; // (≈ −9.74: the water's edge 0.8 m behind its back)
      n.vel = { x: 0, y: 0, z: 0 };
      // the knockback the receiver actually got
      let kb: { x: number; y: number; z: number } | null = null;
      const recv = n.receiveHit.bind(n);
      n.receiveHit = (hit, ctx) => {
        if (hit.kind === 'sprintSlash') kb = { ...hit.knockback };
        return recv(hit, ctx);
      };
      const p0 = { ...n.pos };
      let inZone = false;
      let along = 0;
      let lateral = 0;
      let airborne = false;
      let pushing = false;
      w.step(scriptedInput(RUN, ['attack']));
      for (let i = 0; i < 60; i++) {
        w.step(scriptedInput(RUN, [], i === 0 ? ['attack'] : []));
        if (water) inZone ||= w.sim.physics.inZone(n.bounds(), 'deepWater');
        if (!kb) continue;
        const k = kb as { x: number; z: number };
        const kl = Math.hypot(k.x, k.z);
        if (n.pushInfo()) pushing = true;
        else if (pushing) break; // the push is over (afterwards the now-alert blade walks back at the player)
        if (!pushing) continue;
        const dx = n.pos.x - p0.x;
        const dz = n.pos.z - p0.z;
        along = Math.max(along, (dx * k.x + dz * k.z) / kl);
        lateral = Math.max(lateral, Math.abs(dx * k.z - dz * k.x) / kl);
        airborne ||= !n['grounded'];
      }
      expect(hitsOf(w, 'sprintSlash').length).toBe(1);
      expect(kb, 'the blade received the sprint slash').not.toBeNull();
      const k = kb as unknown as { x: number; z: number };
      const owed = Math.hypot(k.x, k.z) * TACTICS.pushPerSpeed;
      if (LOG) console.log(`[v4.2 real] sprint attack${water ? ' toward deep water' : ''}: knockback ${Math.hypot(k.x, k.z).toFixed(2)} m/s → owed ${owed.toFixed(3)} m; pushed ${along.toFixed(3)} m along, lateral ${lateral.toFixed(3)} m`);
      expect(pushing).toBe(true);
      expect(lateral).toBeLessThanOrEqual(0.15);
      expect(airborne).toBe(false);
      if (water) {
        expect(inZone).toBe(false);
        // the water's edge is 0.8 m ahead of the body's front: stopped there, short of what it was owed
        expect(along).toBeLessThanOrEqual(0.8 + 0.05);
        expect(along).toBeLessThan(owed);
      } else {
        expect(along).toBeGreaterThanOrEqual(owed * 0.85);
        expect(along).toBeLessThanOrEqual(owed * 1.15);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------- v4.3 review fixes
describe('v4.3 — lunge drop limit, zone replacement, overlapping water, stealth veto', () => {
  const pushX = (w: ReturnType<typeof setup>, n: NinjaActor, kb: Vec3) => {
    const h = makeHit(w.player, n, { kind: 'sprintSlash', damage: 1, knockback: 0 });
    h.knockback = { ...kb };
    return deliverHit(w.ctx(), n, h);
  };
  it('B-a: a natural slash tell on a 3 m deck, the player then across the gap: the lunge never drops more than TACTICS.pushMaxDrop', () => {
    const decks = [solid(box3(-10, 0, -5, 0, 3, 8)), solid(box3(1.9, 0, -5, 10, 3, 8))];
    const w = setup([spawn(900, at(-0.55, 3, 0), PI / 2)], at(0.3, 3, 0.6), flatLevel(decks));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let moved = false;
    let struck = false;
    let minY = Infinity;
    for (let i = 0; i < 100; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      const a = n.debug().action;
      // during the tell he steps across the gap onto the other deck (same height), in the blade's view
      if (a === 'windup' && !moved) {
        moved = true;
        w.player.pos = { x: 2.3, y: 3.001, z: 0 };
      }
      if (a === 'strike') struck = true;
      if (a === 'strike' || a === 'recover') minY = Math.min(minY, n.pos.y); // (a later pursuit drop link is legal)
    }
    if (LOG) console.log(`[v4.3 B-a] strike ${struck}, lowest feet in strike / recover ${minY.toFixed(3)} m`);
    expect(moved && struck).toBe(true);
    expect(n.debug().lastKnown?.x).toBeCloseTo(2.3, 1); // the lunge aimed across the gap
    expect(minY).toBeGreaterThan(3 - TACTICS.pushMaxDrop);
  });
  it('B-a (inward lip): a blade grounded on a 3 m deck LIP (x 0.26 / 0.29 / 0.31, the deck ends at 0) keeps its full lunge inward and hits', () => {
    for (const x of [0.26, 0.29, 0.31]) {
      const w = setup([spawn(900, at(x, 3, 0), -PI / 2)], at(-2.02, 3, 0), flatLevel([solid(box3(-10, 0, -5, 0, 3, 5))]));
      w.run(0.05);
      const n = w.ninjas[0];
      expect(n['grounded'], `x ${x}`).toBe(true); // held up by the engine's full-footprint rule
      n.notice(w.ctx(), w.player.pos, 'group');
      let moved = false;
      let planned = -1;
      let minY = Infinity;
      const hits0 = w.events('hit').length;
      for (let i = 0; i < 120; i++) {
        w.step(emptyInput());
        const a = n.debug().action;
        if (a === 'windup' && !moved) {
          moved = true;
          w.player.pos = { x: -2.55, y: 3.001, z: 0 }; // he steps back during the tell (still in view)
        }
        if (a === 'strike' && planned < 0) planned = n['lungeLeft'] as number;
        if (a === 'strike' || a === 'recover') minY = Math.min(minY, n.pos.y);
      }
      const hits = w.events('hit').slice(hits0).filter((e) => e.p.targetId === w.player.id).length;
      if (LOG) console.log(`[v4.3 lip] x ${x}: planned lunge ${planned.toFixed(3)} m, hits ${hits}, lowest feet ${minY.toFixed(3)}`);
      expect(planned, `x ${x}`).toBeGreaterThan(0.8);
      expect(hits, `x ${x}`).toBeGreaterThan(0);
      expect(minY, `x ${x}`).toBeGreaterThan(2.9);
    }
  });
  // a natural tell, the player stepping to `to` during it; returns the planned lunge, hits on him and the lowest feet
  const tellAndStep = (w: ReturnType<typeof setup>, n: NinjaActor, to: Vec3, shared = false) => {
    n.notice(w.ctx(), w.player.pos, 'group');
    let moved = false;
    let planned = -1;
    let minY = Infinity;
    const hits0 = w.events('hit').length;
    for (let i = 0; i < 120; i++) {
      w.step(emptyInput());
      const a = n.debug().action;
      if (a === 'windup' && !moved) {
        moved = true;
        w.player.pos = { ...to };
        if (shared) n.notice(w.ctx(), { ...to }, 'group'); // (a squad-mate's sighting: he left the blade's cone)
      }
      if (a === 'strike' && planned < 0) planned = n['lungeLeft'] as number;
      if (a === 'strike' || a === 'recover') minY = Math.min(minY, n.pos.y);
    }
    return { moved, planned, minY, hits: w.events('hit').slice(hits0).filter((e) => e.p.targetId === w.player.id).length, x: n.pos.x };
  };
  it('B-a (parallel to the lip): a blade on the lip (x 0.29 / 0.31) lunging ALONG the edge keeps its full reach and hits', () => {
    for (const x of [0.29, 0.31]) {
      const w = setup([spawn(900, at(x, 3, 0), 0)], at(x, 3, 2.02), flatLevel([solid(box3(-10, 0, -5, 0, 3, 8))]));
      w.run(0.05);
      const r = tellAndStep(w, w.ninjas[0], { x, y: 3.001, z: 2.55 });
      if (LOG) console.log(`[v4.3 parallel] x ${x}: planned ${r.planned.toFixed(3)} m, hits ${r.hits}, lowest ${r.minY.toFixed(3)}`);
      expect(r.moved && r.planned > 0.8, `x ${x}`).toBe(true);
      expect(r.hits, `x ${x}`).toBeGreaterThan(0);
      expect(r.minY, `x ${x}`).toBeGreaterThan(2.9);
    }
  });
  it('B-a (narrow beam): a blade on a 0.2 m beam off its centre, the player stepping to the opposite deck — it stays on the beam', () => {
    const level = flatLevel([solid(box3(-0.1, 0, -5, 0.1, 3, 8)), solid(box3(1.6, 0, -5, 10, 3, 8))]);
    const w = setup([spawn(900, at(0.15, 3, 0), 0)], at(0.15, 3, 2.0), level);
    w.run(0.05);
    expect(w.ninjas[0]['grounded']).toBe(true); // standing on the beam by the engine's overlap rule
    const r = tellAndStep(w, w.ninjas[0], { x: 1.9, y: 3.001, z: 2.4 });
    if (LOG) console.log(`[v4.3 beam] planned ${r.planned.toFixed(3)} m, lowest ${r.minY.toFixed(3)}`);
    expect(r.moved && r.planned >= 0).toBe(true);
    expect(r.minY).toBeGreaterThan(2.9);
  });
  it('B-a (step down): a lunge carries down 1.4 m and 1.5 m (reach), and stops at the edge of a 1.51 m drop', () => {
    for (const d of [1.4, 1.5, 1.51]) {
      const level = flatLevel([solid(box3(-10, 0, -5, 0, 3, 5)), solid(box3(0, 0, -5, 10, 3 - d, 5))]);
      const w = setup([spawn(900, at(-0.55, 3, 0), PI / 2)], at(0.3, 3, 0.6), level);
      w.run(0.05);
      const n = w.ninjas[0];
      const r = tellAndStep(w, n, { x: 2.3, y: 3 - d + 0.001, z: 0 });
      if (LOG) console.log(`[v4.3 down ${d}] planned ${r.planned.toFixed(3)} m, lowest ${r.minY.toFixed(3)}, x ${r.x.toFixed(3)}`);
      if (d <= TACTICS.pushMaxDrop) expect(r.minY, `${d}`).toBeLessThan(3 - d + 0.1); // reached the lower floor
      else expect(r.minY, `${d}`).toBeGreaterThan(2.9); // stopped at the edge
    }
  });
  it('B-a (part 5): every strike / recovery frame is tested, not only the first airborne one — a legal first drop onto a narrow tread never carries on into a 3 m fall', () => {
    const level = flatLevel([solid(box3(-10, 0, -5, 0, 3, 8)), solid(box3(0.04, 0, -5, 0.17, 2.1, 8)), solid(box3(1.6, 0, -5, 10, 3, 8))]);
    // (the tell is drawn with him still on the first deck's lip — a player on the other deck draws a pursuit instead)
    const w = setup([spawn(900, at(0.2, 3, 0), PI / 2)], at(0.3, 3, 0.75), level);
    w.run(0.05);
    const r = tellAndStep(w, w.ninjas[0], { x: 2.3, y: 3.001, z: 0 }, true);
    if (LOG) console.log(`[v4.3 tread] planned ${r.planned.toFixed(3)} m, lowest feet ${r.minY.toFixed(3)}`);
    expect(r.moved && r.planned > 0.5).toBe(true); // a real lunge toward the tread and the gap
    expect(r.minY).toBeGreaterThan(3 - TACTICS.pushMaxDrop - 1e-6);
  });
  it('B-a (part 5): support removed under a striking blade — it falls at once (the rejected step is resolved again; no stale grounded flag)', () => {
    const w = setup([spawn(900, at(0, 3, 0), 0)], at(0, 3, 1.8), flatLevel());
    w.sim.physics.setDynamicSolids([{ ...solid(box3(-5, 0, -5, 5, 3, 5), 'wood'), tag: 'lift' }]);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let removedAt = -1;
    let y03 = NaN;
    for (let i = 0; i < 240; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      if (removedAt < 0 && n.debug().action === 'strike') {
        removedAt = i;
        w.sim.physics.setDynamicSolids([]);
      }
      if (removedAt >= 0 && i === removedAt + 18) y03 = n.pos.y;
    }
    if (LOG) console.log(`[v4.3 hover] feet 0.3 s after the platform vanished: ${y03.toFixed(3)} m`);
    expect(removedAt).toBeGreaterThanOrEqual(0);
    expect(y03).toBeLessThan(2.5); // falling, not hovering until the recovery ends
  });
  it('B-b: a zone array REPLACED with one of the same length is seen at once (no stale hazard cache)', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-8, 0, -8), flatLevel([], [zone('deepWater', box3(30, -1, 30, 40, 0.5, 40))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 99;
    pushX(w, n, { x: -9, y: 0, z: 0 }); // primes any cache with the distant water
    w.run(0.6, emptyInput(), () => (w.player.health.invuln = 5));
    const x = n.pos.x;
    w.sim.physics.level.zones = [zone('killVolume', box3(x + 0.49, -0.2, -3, x + 3, 2, 3))];
    n['flinchImmunity'] = 0;
    pushX(w, n, { x: 9, y: 0, z: 0 });
    let inZone = false;
    w.run(0.6, emptyInput(), () => {
      w.player.health.invuln = 5;
      inZone ||= w.sim.physics.inZone(n.bounds(), 'killVolume');
    });
    expect(n.alive()).toBe(true);
    expect(inZone).toBe(false);
  });
  it('S-a: overlapping water zones do not pin a blade — a push travels toward the union\'s exit', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-8, 0, -8), flatLevel([], [zone('deepWater', box3(-4, -1, -3, 0.12, 0.5, 3)), zone('deepWater', box3(-0.12, -1, -3, 4, 0.5, 3))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n['backstepCd'] = 99;
    const z0 = n.pos.z;
    pushX(w, n, { x: 0, y: 0, z: 9 });
    let maxZ = z0;
    w.run(2.3, emptyInput(), () => {
      w.player.health.invuln = 5;
      maxZ = Math.max(maxZ, n.pos.z);
    });
    if (LOG) console.log(`[v4.3 S-a] pushed ${(maxZ - z0).toFixed(3)} m through overlapping water`);
    expect(maxZ - z0).toBeGreaterThan(1.5);
  });
  it('S-b: one HIDDEN frame while cover already blocks the view is no stealth loss (no replay); a hidden veto in the open still replays', () => {
    const run = (wall: boolean, hiddenFrames: number, dist: number) => {
      const w = setup([spawn(900, at(0, 0, dist), PI)], at(0, 0, 0), flatLevel());
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), w.player.pos, 'group');
      w.run(1, emptyInput(), () => (w.player.health.invuln = 5));
      if (wall) w.sim.physics.setDynamicSolids([{ ...solid(box3(-3, 0, dist / 2 - 0.1, 3, 3, dist / 2 + 0.1), 'wood'), tag: 'gate' }]);
      const st = w.player.stealth.bind(w.player);
      let k = 0;
      w.player.stealth = () => (k < hiddenFrames ? { ...st(), hidden: true } : st());
      let reacted = false;
      w.run(1, emptyInput(), () => {
        w.player.health.invuln = 5;
        if (n.view().anim === 'alerted') reacted = true;
        k++;
      });
      const latched = n['lostToStealth'] as boolean;
      w.player.stealth = st;
      w.sim.physics.setDynamicSolids([]);
      w.run(1.5, emptyInput(), () => {
        w.player.health.invuln = 5;
        if (n.view().anim === 'alerted') reacted = true;
      });
      return { reacted, latched };
    };
    // cover + one hidden frame inside the reveal range: cover blocked the view, not his stealth → no loss, no replay
    expect(run(true, 1, 1.8)).toEqual({ reacted: false, latched: false });
    // hidden beyond the reveal range in the open: the profile itself vetoed the sighting → a stealth loss is recorded
    const w = setup([spawn(900, at(0, 0, 8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const st = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...st(), hidden: true });
    w.run(0.4, emptyInput(), () => (w.player.health.invuln = 5));
    expect(distXZ(n.pos, w.player.pos)).toBeGreaterThan(2.5); // still outside the reveal range
    expect(n['lostToStealth']).toBe(true);
  });
});

// ------------------------------------------------------------------------------------- LAUNCHED (plan §11.10)
describe('launched — the launcher throws a grounded light blade into the air (shared LAUNCH)', () => {
  const launcher = (w: ReturnType<typeof setup>, n: NinjaActor, kb = 0) => {
    const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 1, knockback: kb, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
    h.launch = LAUNCH.vy;
    return deliverHit(w.ctx(), n, h);
  };
  const airHit = (w: ReturnType<typeof setup>, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 }));
  it('a grounded blade mid (committed) wind-up: launched (anim launched), wind-up cancelled, every token released; apex ≈ 2 m; lands into getUp LAUNCH.landGetUp, then the knockdown immunity', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 240 && !(n.debug().action === 'windup' && n.view().animProgress >= TACTICS.commitFrac); i++) {
      w.player.health.invuln = 5;
      w.step();
    }
    expect(n.debug().action).toBe('windup');
    const sq = squadFor(w.sim.physics, 0);
    const y0 = n.pos.y;
    launcher(w, n);
    expect(n.debug().action).toBe('launched');
    w.player.health.invuln = 5;
    w.step(); // (the view is refreshed by the ninja's update)
    expect(n.view().anim).toBe('launched');
    expect(n.view().telegraph).toBeUndefined();
    expect(sq.melee.has(n.id)).toBe(false);
    let apex = n.pos.y;
    let landed = -1;
    let upAt = -1;
    let struck = false;
    const t0 = w.sim.time;
    for (let i = 0; i < 180 && upAt < 0; i++) {
      w.player.health.invuln = 5;
      w.step();
      apex = Math.max(apex, n.pos.y);
      const a = n.debug().action;
      if (a === 'strike') struck = true;
      if (a === 'getUp' && landed < 0) landed = w.sim.time - t0;
      if (landed >= 0 && a !== 'getUp' && upAt < 0) upAt = w.sim.time - t0;
    }
    if (LOG) console.log(`[launch] apex ${(apex - y0).toFixed(2)} m, landed ${landed.toFixed(2)} s, up ${upAt.toFixed(2)} s`);
    expect(struck).toBe(false);
    expect(apex - y0).toBeGreaterThan(1.8);
    expect(upAt - landed).toBeCloseTo(LAUNCH.landGetUp, 1);
    // the shared immunity: another launcher now is only the heavy hit it also is (a stagger)
    launcher(w, n);
    expect(n.debug().action).not.toBe('launched');
  });
  it('juggle: the first LAUNCH.juggleMax air hits lift it by juggleVy × falloff^k; later air hits only damage', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n['health'].hp = 999;
    launcher(w, n);
    w.run(0.3, emptyInput(), () => (w.player.health.invuln = 5));
    const lifts: number[] = [];
    for (let k = 0; k < LAUNCH.juggleMax + 1; k++) {
      n.vel.y = -1;
      airHit(w, n);
      lifts.push(n.vel.y);
      expect(n.debug().action).toBe('launched');
    }
    for (let k = 0; k < LAUNCH.juggleMax; k++) expect(lifts[k]).toBeCloseTo(LAUNCH.juggleVy * Math.pow(LAUNCH.juggleFalloff, k), 6);
    expect(lifts[LAUNCH.juggleMax]).toBe(-1); // only damage
  });
  it('a first launch needs footing: an airborne (jumping) blade takes the launcher as a heavy hit', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.pos.y = 0.5;
    n.vel.y = 2;
    n['grounded'] = false;
    launcher(w, n);
    expect(n.debug().action).toBe('stagger');
  });
  it('never into a hazard: launched toward a kill volume / deep water beside it, the airborne body stays out', () => {
    for (const k of ['killVolume', 'deepWater'] as const) {
      const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel([], [zone(k, box3(-3, -1, 2.3, 3, 2, 6))]));
      w.run(0.05);
      const n = w.ninjas[0];
      launcher(w, n, 9); // knockback +Z, toward the zone 0.15 m behind its back
      let inZone = false;
      w.run(2, emptyInput(), () => {
        w.player.health.invuln = 5;
        inZone ||= w.sim.physics.inZone(n.bounds(), k);
      });
      expect(inZone, k).toBe(false);
      expect(n.alive(), k).toBe(true);
    }
  });
});

// ------------------------------------------------------------------------------------- AMBUSH (EnemySpawn.ambush)
// the real levels these ambush tests read, built ONCE per seed (a journey build costs seconds on CI); a test that changed
// a cached level's solids would invalidate the next one, so the cache refuses one whose solid count moved
const levelCache = new Map<string, { L: Level; solids: number }>();
const cachedLevel = (kind: 'journey' | 'ascent', seed: number): Level => {
  const key = `${kind}:${seed}`;
  let c = levelCache.get(key);
  if (!c) {
    const L = kind === 'journey' ? buildJourney(seed) : buildAscent(seed);
    c = { L, solids: L.solids.length };
    levelCache.set(key, c);
  }
  if (c.L.solids.length !== c.solids) throw new Error(`cached level ${key} was mutated`);
  return c.L;
};
describe('blade AMBUSH (EnemySpawn.ambush: passive in cover until the group springs; bandit reference)', { timeout: 120_000 }, () => {
  beforeAll(() => {
    for (const seed of [1, 2, 3]) {
      cachedLevel('journey', seed);
      cachedLevel('ascent', seed);
    }
  }, 120_000);
  const road = { at: at(0, 0, 0), radius: 3 };
  const amb = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, { groupId: 30, ambush: road, ...extra });
  const world = (spawns = [amb(900, -4, 6), amb(901, 4, 6), amb(902, 0, 8)]) => {
    const w = setup(spawns, at(0, 0, -20), flatLevel());
    w.run(0.05);
    return w;
  };
  const strikeStart = (n: NinjaActor) => n.debug().action === 'windup' || n.debug().action === 'throwWindup';
  it('in plain view they stay passive (crouched); the road trigger springs the group once: one event at the cover centroid, a COUNTED rise, no strike start before 0.8 s', () => {
    const w = world();
    for (let z = -20; z <= -4; z += 0.1) {
      w.player.pos = at(0, 0, z);
      w.player.health.invuln = 5;
      w.step();
    }
    for (const n of w.ninjas) {
      expect(n.awareness()).toBe('unaware');
      expect(n.ambushPhase()).toBe('hidden');
      expect(n.view().anim).toBe('crouch');
      expect(distXZ(n.pos, n.spawnPos)).toBeLessThan(0.05);
    }
    expect(w.events('ambush')).toHaveLength(0);
    w.player.pos = at(0, 0, -2.5); // inside the road radius
    w.step();
    const ev = w.events('ambush');
    expect(ev).toHaveLength(1);
    expect(ev[0].p.groupId).toBe(30);
    expect(ev[0].p.duration as number).toBeGreaterThanOrEqual(0.6);
    expect((ev[0].p.pos as Vec3).x).toBeCloseTo(0, 6);
    expect((ev[0].p.pos as Vec3).z).toBeCloseTo((6 + 6 + 8) / 3, 6);
    const rise = Math.round(NINJA_AI.ambushTell / (1 / 60));
    let frames = 0;
    for (; frames < 200 && w.ninjas.some((n) => n.inAmbush()); frames++) {
      for (const n of w.ninjas) if (n.inAmbush()) expect(n.view().anim === 'standUp' || n.ambushPhase() === 'rise').toBe(true);
      w.player.health.invuln = 5;
      w.step();
    }
    expect(frames).toBe(rise); // counted frames, from the tick after the spring
    const t0 = ev[0].time;
    let firstStrike = Infinity;
    w.run(4, emptyInput(), () => {
      w.player.health.invuln = 5;
      for (const n of w.ninjas) if (strikeStart(n)) firstStrike = Math.min(firstStrike, w.sim.time - t0);
    });
    if (LOG) console.log(`[ambush] rise ${frames} frames, first strike start ${firstStrike.toFixed(3)} s after the event`);
    expect(firstStrike).toBeGreaterThanOrEqual(NINJA_AI.ambushNoStrike - 1e-6);
    expect(firstStrike).toBeLessThan(4);
    w.player.pos = at(0, 0, -30);
    w.run(1);
    w.player.pos = at(0, 0, -1);
    w.run(0.5);
    expect(w.events('ambush')).toHaveLength(1); // once
  });
  // THE NARROWED RULE (NINJA_AI.ambushAlertAbove): only an ambusher posted MORE than 1.5 m above its road trigger's point
  // rises ALERT on where the trigger found him when it cannot see him; one at road level rises as on main — suspicious,
  // investigating the road point.
  const unseenSpring = (postY: number) => {
    const ledge = postY > 0 ? [solid(box3(-6, 0, 4.4, -2, postY, 8))] : [];
    const w = setup([spawn(900, at(-4, postY, 6), PI, { groupId: 30, ambush: road })], at(0, 0, -20), flatLevel([solid(box3(-6, 0, 3.6, -2, postY + 3, 4)), ...ledge])); // a wall between it and the road
    w.run(0.05);
    const n = w.ninjas[0];
    w.player.pos = at(0, 0, -2.5);
    w.step();
    w.player.pos = at(0, 0, -12); // he walked on, out of sight
    for (let i = 0; i < 60 && n.inAmbush(); i++) w.step();
    expect(n.inAmbush()).toBe(false);
    return n;
  };
  it('an ambusher posted ABOVE its road (3.2 m, as K3) rises ALERT on where the road trigger found an UNSEEN player', () => {
    const n = unseenSpring(3.2);
    expect(n.awareness()).toBe('alert');
    expect(distXZ((n['lastKnown'] as Vec3 | null) ?? at(99, 0, 99), at(0, 0, -2.5))).toBeLessThan(0.01);
  });
  it('an ambusher at ROAD LEVEL (and one only 1.4 m up) rises as on main: an UNSEEN player leaves it SUSPICIOUS, investigating the road point', () => {
    for (const y of [0, 1.4]) {
      const n = unseenSpring(y);
      expect(n.awareness(), `post ${y} m`).toBe('suspicious');
      expect(distXZ((n['stim'] as Vec3 | null) ?? at(99, 0, 99), road.at), `post ${y} m`).toBeLessThan(0.01);
    }
  });
  // the K3 case (the review of e0b2ef0): THE REAL K3 — the journey's leg-3 terrace, its two hidden blades 2105 / 2106
  // alone (as on rn/journey-k3: no archer, no sentry), the REAL player, journey seeds 1–3. Three inputs: the reviewer's
  // repro (runs north from (36, 409.5) through the trigger towards the bank foot (36, 419.52) for 1.2 s after the spring,
  // then stops), standing at the bank foot from the spring on, and walking away south on open ground. BOTH blades
  // descend and BOTH start a strike within the bound (12 / 12 / 6 s): an ambush knows only where he was at the spring;
  // one who ducked under the deck is searched for and found.
  const k3Real = (seed: number) => {
    const L = cachedLevel('journey', seed);
    const blades = L.spawns.enemies.filter((e) => e.id === 2105 || e.id === 2106);
    const w = setupReal(blades, at(36, 47.85, 409.5), L, 0);
    w.run(0.05);
    return w;
  };
  for (const [input, bound] of [['runs to the bank foot and stops (the reviewer repro)', 12], ['stands at the bank foot', 12], ['walks away on open ground', 6]] as const)
    it(`the K3 case (real terrace, seeds 1–3) — ${input}: both blades rise ALERT, BOTH descend and BOTH start a strike within ${bound} s`, () => {
      for (const seed of [1, 2, 3]) {
        const w = k3Real(seed);
        let springAt = -1;
        const struck = new Map<number, number>();
        const down = new Set<number>();
        for (let i = 0; i < 30 * 60 && struck.size < 2; i++) {
          const sinceSpring = springAt < 0 ? -1 : w.sim.time - springAt;
          let inp = emptyInput();
          if (springAt < 0 || (input.startsWith('runs') && sinceSpring < 1.2) || (input.startsWith('stands') && w.player.pos.z < 419.3)) inp = scriptedInput(['forward'], [], [], 0);
          if (springAt >= 0 && input.startsWith('walks')) {
            inp = scriptedInput(['forward'], [], [], PI);
            inp.move = { x: 0, y: 0.45 }; // a WALK (stick < 0.5), not a run
          }
          w.player.health.invuln = 5;
          w.step(inp);
          if (springAt < 0 && w.events('ambush').length) springAt = w.sim.time;
          if (springAt < 0) continue;
          for (const n of w.ninjas) {
            if (n.pos.y < 49) down.add(n.id);
            if (!struck.has(n.id) && strikeStart(n)) struck.set(n.id, w.sim.time - springAt);
          }
          if (Math.abs(w.sim.time - springAt - 0.65) < 0.5 / 60) for (const n of w.ninjas) expect(n.awareness(), `seed ${seed}: rose alert`).toBe('alert');
          if (w.sim.time - springAt > bound + 0.5) break;
        }
        expect(springAt, `seed ${seed}: sprung`).toBeGreaterThan(0);
        expect([...down].sort(), `seed ${seed}: both descended`).toEqual([2105, 2106]);
        expect(struck.size, `seed ${seed}: both struck (${JSON.stringify([...struck])})`).toBe(2);
        for (const [id, t] of struck) expect(t, `seed ${seed}: ${id} first strike`).toBeLessThan(bound);
      }
    });
  it('the valid ESCAPE stays one (real terrace, seed 1, inputs only): he runs into the trigger, sprints back over the low south edge and crouches behind the lower bank — both blades SEARCH the captured spring point (3.7 s), go unaware (8.7 s), take their POSTS as their goal, and never telegraph or strike', () => {
    const level = cachedLevel('journey', 1);
    const w = setupReal(level.spawns.enemies.filter((e) => e.id === 2105 || e.id === 2106), at(36, 47.802, 409.5), level, 0, { autoRespawn: false });
    let t0 = -1;
    let spring: Vec3 | null = null;
    w.sim.events.on('ambush', () => {
      t0 = w.sim.time;
      spring = { ...w.player.pos };
    });
    const idle = scriptedInput([]);
    const trace = w.ninjas.map((n) => ({ home: { ...n['spawnPos'] } as Vec3, searching: -1, unaware: -1, firstSearch: null as Vec3 | null, returnAt: -1, seen: 0 }));
    for (let i = 0; i < 20 * 60; i++) {
      const p = w.player.pos;
      const age = t0 < 0 ? -1 : w.sim.time - t0;
      const move = (z: number, fast = false, jump = false) => (Math.abs(p.z - z) < 0.19 && !jump ? idle : scriptedInput(fast ? ['forward', 'sprint'] : ['forward'], jump ? ['jump'] : [], [], Math.atan2(36 - p.x, z - p.z)));
      const cmd = age < 0 ? move(414) : age < 0.73 ? move(406, true, Math.round(age * 60) === 31) : age < 2 ? move(405.35) : scriptedInput(['sneak']);
      const stamp = w.sim.time;
      w.step(cmd);
      if (t0 < 0) continue;
      w.ninjas.forEach((n, k) => {
        const s = trace[k];
        const d = n.debug() as { awareness: string; seen?: boolean; lastKnown?: Vec3 | null; goal?: Vec3 | null };
        if (d.seen) s.seen++;
        if (s.searching < 0 && d.awareness === 'searching') {
          s.searching = stamp - t0;
          s.firstSearch = d.lastKnown ? { ...d.lastKnown } : null;
        }
        if (s.unaware < 0 && s.searching >= 0 && d.awareness === 'unaware') s.unaware = stamp - t0;
        if (s.unaware >= 0 && s.returnAt < 0 && d.goal && distXZ(d.goal, s.home) < 0.01) s.returnAt = stamp - t0;
      });
    }
    expect(w.events('ambush')).toHaveLength(1);
    expect(w.events('enemyTelegraph')).toHaveLength(0); // no strike, no throw ever started
    for (const s of trace) {
      expect(s.seen).toBe(0);
      expect(s.firstSearch).toEqual(spring); // they search the point the trigger captured
      expect(s.searching).toBeCloseTo(3.7, 1);
      expect(s.unaware).toBeCloseTo(8.7, 1);
      expect(s.returnAt).toBeGreaterThanOrEqual(s.unaware); // they START returning (a blade that dropped off the deck cannot walk back up to its post)
    }
  });
  // THE NARROWED RULE, everywhere else: (a) the list — on the journey (seeds 1–3) only group 232 (K3's deck, 3.2 m over its
  // trigger) has a BLADE ambusher posted more than NINJA_AI.ambushAlertAbove over its trigger; today's layout has none
  // (its ambushes are bandits, with their own rise). (b) the captain's reviewer's group-300 repro and (c) a controlled
  // no-sight spring at group 201 are trace-identical to main (8c1412f5: hashes recorded there).
  const bladeAbove = (L: Level) => [...new Set(L.spawns.enemies.filter((e) => e.ambush && e.kind === 'ninja' && (e.class ?? 'blade') === 'blade' && e.pos.y - e.ambush.at.y > NINJA_AI.ambushAlertAbove).map((e) => e.groupId))].sort();
  it('the list: only group 232 (K3) qualifies on the journey (seeds 1–3); nothing on today\'s layout', () => {
    for (const seed of [1, 2, 3]) {
      expect(bladeAbove(cachedLevel('journey', seed)), `journey ${seed}`).toEqual([232]);
      expect(bladeAbove(cachedLevel('ascent', seed)), `ascent ${seed}`).toEqual([]);
    }
  });
  const traceHash = (w: ReturnType<typeof setupReal>, ids: number[], h: number) => {
    let s = `${Math.round(w.player.pos.x * 1e4)},${Math.round(w.player.pos.y * 1e4)},${Math.round(w.player.pos.z * 1e4)}`;
    for (const n of w.ninjas.filter((q) => ids.includes(q.id))) s += `|${n.id}:${Math.round(n.pos.x * 1e4)},${Math.round(n.pos.y * 1e4)},${Math.round(n.pos.z * 1e4)}:${n.awareness()}:${n.debug().action}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  };
  it("the reviewer's GROUP-300 repro is UNCHANGED (seed 1: sprints into the trigger from (59.5, −381.3), jumps west, crouches): both blades stay SUSPICIOUS; the trace equals main's", () => {
    const L = cachedLevel('journey', 1);
    const w = setupReal(L.spawns.enemies.filter((e) => e.groupId === 300), at(59.5, 0, -381.3), L, 0, { autoRespawn: false });
    w.player.pos.y = w.sim.physics.groundHeight(59.5, -381.3, 10).y;
    let t0 = -1;
    w.sim.events.on('ambush', () => (t0 = w.sim.time));
    let h = 2166136261;
    for (let i = 0; i < 12 * 60; i++) {
      const age = t0 < 0 ? -1 : w.sim.time - t0;
      const cmd = age < 0 ? scriptedInput(['forward', 'sprint'], [], [], PI) : age < 1e-9 ? scriptedInput(['forward'], ['jump'], [], -PI / 2) : age < 0.4 ? scriptedInput(['forward'], [], [], -PI / 2) : scriptedInput(['sneak']);
      w.player.health.invuln = 5;
      w.step(cmd);
      h = traceHash(w, [2300, 2301], h);
      if (age > 0.7 && age < 0.72) for (const n of w.ninjas) expect(n.awareness(), `${n.id} after the rise`).toBe('suspicious');
    }
    expect(t0).toBeGreaterThan(0);
    expect(h.toString(16)).toBe(PIN_300);
  });
  // (group 201 was retired by #861 (summerFights.ts); fixed-level replacement carrying its no-sight rule without a map or trace pin)
  it('a controlled NO-SIGHT road-level spring (fixed level: one tick on the trigger, then 40 m back): 1 ambush event, ambusher SUSPICIOUS, and in 20 s never alerts or begins a strike', () => {
    const w = setup([amb(900, -4, 6)], at(0, 0, -40), flatLevel([solid(box3(-6, 0, 3.6, -2, 3, 4))]));
    w.run(0.05);
    const n = w.ninjas[0];
    Object.assign(w.player.pos, at(0, 0, 0));
    w.step();
    expect(w.events('ambush')).toHaveLength(1);
    Object.assign(w.player.pos, at(0, 0, -40));
    let sawSusp = false;
    for (let i = 0; i < 20 * 60; i++) {
      w.player.health.invuln = 5;
      w.step();
      if (i === 40) {
        expect(n.awareness(), 'suspicious after the rise').toBe('suspicious');
        expect(distXZ((n['stim'] as Vec3 | null) ?? at(99, 0, 99), road.at)).toBeLessThan(0.01);
        sawSusp = true;
      }
      expect(n.awareness(), `step ${i}: never alerts`).not.toBe('alert');
      expect(strikeStart(n), `step ${i}: never strikes`).toBe(false);
    }
    expect(sawSusp).toBe(true);
  });
  it('a sprung ambush whose road trigger did NOT fire (a struck lurker) rises as before: the struck one knows from the blow; an UNSEEN mate is suspicious at the road point', () => {
    const w = setup([amb(900, -4, 6), amb(901, 4, 6, { pos: at(4, 0, 6) })], at(0, 0, -20), flatLevel([solid(box3(2, 0, 3.6, 6, 3, 4))])); // a wall before 901
    w.run(0.05);
    w.player.pos = at(-4, 0, 3.5);
    const n900 = w.ninjas.find((n) => n.id === 900)!;
    const n901 = w.ninjas.find((n) => n.id === 901)!;
    n900['health'].hp = 999;
    deliverHit(w.ctx(), n900, makeHit(w.player, n900, { kind: 'shuriken', damage: 1, knockback: 0 }));
    w.player.pos = at(-12, 0, -12); // out of 901's sight
    for (let i = 0; i < 60 && n901.inAmbush(); i++) w.step();
    expect(n900.awareness()).toBe('alert');
    expect(n901.awareness()).toBe('suspicious');
    expect(distXZ((n901['stim'] as Vec3 | null) ?? at(99, 0, 99), road.at)).toBeLessThan(0.01); // investigating the road point
  });
  it('blind to its group shouts: an ordinary squad-mate that spots him does not spring it; a route 4 m ABOVE the road point does not either', () => {
    const w = setup([amb(900, -4, 6), spawn(950, at(0, 0, -6), PI, { groupId: 30 })], at(0, 0, -12), flatLevel());
    w.run(3, emptyInput(), () => (w.player.health.invuln = 5));
    expect(w.ninjas.find((n) => n.id === 950)!.awareness()).not.toBe('unaware');
    expect(w.ninjas.find((n) => n.id === 900)!.ambushPhase()).toBe('hidden');
    const v = setup([amb(900, -4, 6)], at(0, 0, -20), flatLevel([solid(box3(-3, 0, -3, 3, 4, 3))])); // a bridge deck 4 m up
    v.run(0.05);
    v.player.pos = at(0, 4, 0);
    v.run(1, emptyInput(), () => (v.player.health.invuln = 5));
    expect(v.events('ambush')).toHaveLength(0);
  });
  it('a struck lurker springs the group (one event); it rises like the others and its first strike starts ≥ 0.8 s later', () => {
    const w = world();
    w.player.pos = at(-4, 0, 3.5);
    const n = w.ninjas[0];
    n['health'].hp = 999;
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(w.events('ambush')).toHaveLength(1);
    expect(n.ambushPhase()).toBe('rise');
    const t0 = w.sim.time;
    let first = Infinity;
    w.run(2, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (strikeStart(n)) first = Math.min(first, w.sim.time - t0);
    });
    expect(n.inAmbush()).toBe(false);
    expect(first).toBeGreaterThanOrEqual(NINJA_AI.ambushNoStrike - 1e-6);
  });
  it('FOUND (within 2 m): passive and assassinable while he stays within 3 m; the road trigger springs only the others; a strike on it springs it individually (no second event); moving away also makes it join', () => {
    const make = () => {
      const w = setup([spawn(900, at(3.2, 0, 1.2), PI, { groupId: 30, ambush: { at: at(0, 0, 0), radius: 3 } }), amb(901, -4, 6)], at(0, 0, -20), flatLevel());
      w.run(0.05);
      return { w, a: w.ninjas.find((n) => n.id === 900)!, b: w.ninjas.find((n) => n.id === 901)! };
    };
    const { w, a, b } = make();
    w.player.pos = at(4.6, 0, 0.1); // 1.8 m from 900, outside the road radius
    w.run(0.2, emptyInput(), () => (w.player.health.invuln = 5));
    expect(a.ambushPhase()).toBe('found');
    w.player.pos = at(2.6, 0, 0.3); // within 3 m of 900 and inside the road radius: springs 901 only
    w.run(1.2, emptyInput(), () => (w.player.health.invuln = 5));
    expect(w.events('ambush')).toHaveLength(1);
    expect(b.inAmbush()).toBe(false);
    expect(a.ambushPhase()).toBe('found');
    expect(a.awareness()).toBe('unaware');
    a['health'].hp = 999;
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(a.ambushPhase()).toBe('rise');
    expect(w.events('ambush')).toHaveLength(1);
    // moving away: a second world, the found one joins once he leaves
    const m = make();
    m.w.player.pos = at(4.6, 0, 0.1);
    m.w.run(0.2, emptyInput(), () => (m.w.player.health.invuln = 5));
    m.w.player.pos = at(2.6, 0, 0.3);
    m.w.run(0.3, emptyInput(), () => (m.w.player.health.invuln = 5));
    expect(m.a.ambushPhase()).toBe('found');
    m.w.player.pos = at(-1, 0, -4);
    m.w.run(1.2, emptyInput(), () => (m.w.player.health.invuln = 5));
    expect(m.a.inAmbush()).toBe(false);
    expect(m.a.awareness()).not.toBe('unaware');
  });
  it('discovery is evaluated for the WHOLE group before springing: the outcome does not depend on update order', () => {
    for (const order of [0, 1]) {
      // 900 (road trigger side) and 901 (1.8 m from where the player steps): one step springs and finds at once
      const s900 = spawn(900, at(-4, 0, 6), PI, { groupId: 30, ambush: road });
      const s901 = spawn(901, at(2.2, 0, 1.0), PI, { groupId: 30, ambush: road });
      const w = setup(order ? [s901, s900] : [s900, s901], at(0, 0, -20), flatLevel());
      w.run(0.05);
      w.player.pos = at(0.9, 0, -0.2); // inside the road radius AND within 2 m of 901
      w.step();
      expect(w.events('ambush'), `order ${order}`).toHaveLength(1);
      expect(w.ninjas.find((n) => n.id === 901)!.ambushPhase(), `order ${order}`).toBe('found');
      expect(w.ninjas.find((n) => n.id === 900)!.ambushPhase(), `order ${order}`).toBe('rise');
    }
  });
});

describe('launched — launchable(), the juggle rule, the airborne hazard guard', () => {
  const launcher = (w: ReturnType<typeof setup>, n: NinjaActor) => {
    const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 1, knockback: 0, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
    h.launch = LAUNCH.vy;
    return deliverHit(w.ctx(), n, h);
  };
  it('ONE predicate: launchable() is what the receiver uses — grounded / immune / down / lurking decide; an ineligible launch is a heavy stagger', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI), spawn(901, at(3, 0, 6), PI, { groupId: 31, ambush: { at: at(30, 0, 30), radius: 2 } })], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas.find((x) => x.id === 900)!;
    n['health'].hp = 999;
    expect(n.launchable()).toBe(true);
    // immune (the shared knockdown / launch clock)
    n['downImmunity'] = 1;
    expect(n.launchable()).toBe(false);
    launcher(w, n);
    expect(n.debug().action).toBe('stagger');
    n['downImmunity'] = 0;
    w.run(1, emptyInput(), () => (w.player.health.invuln = 5));
    // airborne
    n['grounded'] = false;
    expect(n.launchable()).toBe(false);
    n['grounded'] = true;
    // launched → not launchable again (juggle instead)
    expect(n.launchable()).toBe(true);
    launcher(w, n);
    expect(n.debug().action).toBe('launched');
    expect(n.launchable()).toBe(false);
    // lying in wait
    const lurker = w.ninjas.find((x) => x.id === 901)!;
    expect(lurker.inAmbush()).toBe(true);
    expect(lurker.launchable()).toBe(false);
  });
  it('other airborne hits never raise or zero vertical speed (only the juggle rule lifts)', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n['health'].hp = 999;
    n.pos.y = 1;
    n['grounded'] = false;
    n.vel.y = -2.5;
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 9, heavy: true }));
    expect(n.vel.y).toBe(-2.5);
  });
  it('a STRAIGHT-UP launch under a kill volume 2 m above never enters it (every resolved step checked, vertical included)', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel([], [zone('killVolume', box3(-2, 2, -0.2, 2, 5, 3.8))]));
    w.run(0.05);
    const n = w.ninjas[0];
    launcher(w, n);
    expect(n.debug().action).toBe('launched');
    let inZone = false;
    w.run(2, emptyInput(), () => {
      w.player.health.invuln = 5;
      inZone ||= w.sim.physics.inZone(n.bounds(), 'killVolume');
    });
    expect(inZone).toBe(false);
    expect(n.alive()).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------ v5.1 review fixes
describe('v5.1 — ambush trigger, discovery, evidence order, lethal hits, roster, single-class groups, launch landing', () => {
  const road = (x: number, z: number) => ({ at: at(x, 0, z), radius: 3 });
  const amb = (id: number, x: number, z: number, r = road(0, 0), extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), PI, { groupId: 40, ambush: r, ...extra });
  it('1: the trigger is POSITIONAL — a PHASED player crossing the road at 12.5 m/s springs the group', () => {
    const w = setup([amb(900, -4, 6), amb(901, 4, 6)], at(0, 0, -20), flatLevel());
    w.run(0.05);
    const st = w.player.stealth.bind(w.player);
    w.player.stealth = () => ({ ...st(), hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    for (let z = -10; z <= 10; z += 12.5 / 60) {
      w.player.pos = at(0, 0, z);
      w.step();
    }
    expect(w.events('ambush')).toHaveLength(1);
    for (const n of w.ninjas) expect(n.ambushPhase()).not.toBe('hidden');
  });
  it('2: one FOUND blade never vetoes its group: it stays passive, the squad-mate with another road point rises, one event', () => {
    const w = setup([amb(900, 1, 0), amb(901, 20, 8, road(20, 0))], at(0, 0, -20), flatLevel());
    w.run(0.05);
    w.player.pos = at(0, 0, 0.3); // inside 900's road radius, 1 m from it
    w.step();
    w.step();
    expect(w.events('ambush')).toHaveLength(1);
    expect(w.ninjas.find((n) => n.id === 900)!.ambushPhase()).toBe('found');
    expect(w.ninjas.find((n) => n.id === 901)!.ambushPhase()).toBe('rise');
  });
  it('3: a hit on a squad-mate AFTER discovery releases the found blade (ordered by sequence, not by a captured time)', () => {
    const w = setup([amb(900, 1, 0), amb(901, 6, 3)], at(0, 0, -20), flatLevel());
    w.run(0.05);
    w.player.pos = at(0, 0, 0.3);
    w.run(0.233, emptyInput(), () => (w.player.health.invuln = 5));
    const a = w.ninjas.find((n) => n.id === 900)!;
    const b = w.ninjas.find((n) => n.id === 901)!;
    expect(a.ambushPhase()).toBe('found');
    b['health'].hp = 999;
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'shuriken', damage: 1, knockback: 0 }));
    w.step();
    expect(a.ambushPhase()).toBe('rise');
  });
  it('4: a LETHAL ordinary hit on a lurker springs the surviving group; an assassination stays silent', () => {
    for (const kind of ['swipe', 'assassination'] as const) {
      const w = setup([amb(900, -4, 6), amb(901, 4, 6)], at(0, 0, -20), flatLevel());
      w.run(0.05);
      const v = w.ninjas.find((n) => n.id === 900)!;
      deliverHit(w.ctx(), v, makeHit(w.player, v, { kind, damage: 999, knockback: 0 }));
      w.step();
      expect(v.alive()).toBe(false);
      const other = w.ninjas.find((n) => n.id === 901)!;
      if (kind === 'swipe') {
        expect(w.events('ambush'), kind).toHaveLength(1);
        expect(other.ambushPhase(), kind).toBe('rise');
      } else {
        expect(w.events('ambush'), kind).toHaveLength(0);
        expect(other.ambushPhase(), kind).toBe('hidden');
      }
    }
  });
  it('5: the cover centroid is of ALL the group ambush spawns, whatever the actor order (player spawned inside the trigger)', () => {
    for (const order of [0, 1]) {
      const s = [amb(900, -4, 6), amb(901, 4, 6), amb(902, 0, 6)];
      const w = setup(order ? [...s].reverse() : s, at(0, 0, 0), flatLevel());
      w.step();
      const ev = w.events('ambush');
      expect(ev, `order ${order}`).toHaveLength(1);
      const p = ev[0].p.pos as Vec3;
      expect(p.x, `order ${order}`).toBeCloseTo(0, 6);
      expect(p.z, `order ${order}`).toBeCloseTo(6, 6);
    }
  });
  it('6: a mixed blade / bandit group is not supported — one dev warning from EXPLICIT ambush metadata; the blades spring as their own group', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = setup([amb(900, -4, 6)], at(0, 0, -20), flatLevel());
    // an ORDINARY bandit of the same group that merely has an isLurking() method: no warning (v5.2)
    const plain = createBandit(spawn(911, at(8, 0, 6), PI, { groupId: 40, class: 'bandit' }), w.sim.physics.level, { shuriken: stubShuriken });
    (plain as unknown as { isLurking: () => boolean }).isLurking = () => false;
    w.sim.add(plain);
    w.run(0.05);
    w.player.pos = at(0, 0, -2);
    w.step();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('mixes blades')).length).toBe(0);
    // an ambush-marked bandit (its level spawn carries `ambush`): one warning; the blades are their own group
    const v = setup([amb(900, -4, 6)], at(0, 0, -20), flatLevel());
    const bs = spawn(910, at(4, 0, 6), PI, { groupId: 40, ambush: road(0, 0), class: 'bandit' });
    v.sim.physics.level.spawns.enemies.push(bs);
    v.sim.add(createBandit(bs, v.sim.physics.level, { shuriken: stubShuriken }));
    v.run(0.05);
    v.player.pos = at(0, 0, -2);
    v.step();
    v.player.pos = at(0, 0, -1);
    v.step();
    expect(v.events('ambush').length).toBeGreaterThanOrEqual(1);
    expect(v.ninjas.find((n) => n.id === 900)!.ambushPhase()).not.toBe('hidden');
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('mixes blades')).length).toBe(1);
    warn.mockRestore();
  });
  it('2b (v5.2): a lethal swipe on a SOLO lurker emits no ambush cue (nobody is left to rise)', () => {
    const w = setup([amb(900, -4, 6)], at(0, 0, -20), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 0 }));
    w.step();
    expect(n.alive()).toBe(false);
    expect(w.events('ambush')).toHaveLength(0);
  });
  it('7b (v5.3): a launch drifting off a NARROW static post (0.2 m, held by full-footprint support) never enters the hazard below — 20 bearings, kill volume and deep water', () => {
    for (const k of ['killVolume', 'deepWater'] as const) {
      let entered = 0;
      for (let b = 0; b < 20; b++) {
        const a = (b / 20) * Math.PI * 2;
        const w = setup([spawn(900, at(0.39, 3, 0), PI)], at(-3, 0, -3), flatLevel([solid(box3(-0.1, 0, -0.1, 0.1, 3, 0.1))], [zone(k, box3(0, -1, -5, 5, 0.5, 5))]));
        w.run(0.05);
        const n = w.ninjas[0];
        expect(n['grounded'], `bearing ${b}`).toBe(true);
        const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 1, knockback: 0, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
        h.launch = LAUNCH.vy;
        h.knockback = { x: Math.cos(a) * 2, y: 0, z: Math.sin(a) * 2 };
        deliverHit(w.ctx(), n, h);
        let inZone = false;
        w.run(3, emptyInput(), () => {
          w.player.health.invuln = 5;
          if (n.alive()) inZone ||= w.sim.physics.inZone(n.bounds(), k);
        });
        if (inZone || !n.alive()) entered++;
      }
      if (LOG) console.log(`[v5.3 post] ${k}: ${entered} of 20 bearings entered`);
      expect(entered, k).toBe(0);
    }
  });
  it('7c (v5.5): a separation push on a RISING launched blade never carries it into a hazard (judged against the pose before separation) — the phantom fixture', () => {
    for (const k of ['killVolume', 'deepWater'] as const) {
      // a thin hazard slab beside it in the air (x ≥ 0.40, y 2.19–2.35); launcher 8 damage, 1.5 m/s carry (sideways,
      // along +z), 11.5 m/s lift; once its body spans the slab's height the player walks into it from −x, pressing it
      // toward the slab (the rise itself never enters: the airborne guard)
      const w = setup([spawn(900, at(0, 0, 0), PI / 2)], at(-3, 0, 0), flatLevel([], [zone(k, box3(0.4, 2.19, -5, 5, 2.35, 5))]));
      const n = w.ninjas[0];
      w.run(0.05);
      n['health'].hp = 999;
      const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 8, knockback: 0, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
      h.launch = LAUNCH.vy;
      h.knockback = { x: 0, y: 0, z: 1.5 };
      deliverHit(w.ctx(), n, h);
      expect(n.debug().action, k).toBe('launched');
      let frames = 0;
      let pushed = 0;
      w.run(2, emptyInput(), () => {
        w.player.health.invuln = 5;
        const b = n.bounds();
        // walking into it (0.2 m of overlap every frame) while its body spans the slab's height and his
        if (b.max.y > 2.19 && b.min.y < 1.6) {
          w.player.pos = { x: n.pos.x - 0.5, y: 0, z: n.pos.z };
          pushed++;
        } else w.player.pos = { x: -3, y: 0, z: 0 };
        if (n.alive() && w.sim.physics.inZone(n.bounds(), k)) frames++;
      });
      expect(pushed, k).toBeGreaterThan(3);
      if (LOG) console.log(`[v5.5 separation] ${k}: overlap frames ${frames}, alive ${n.alive()}, x ${n.pos.x.toFixed(3)}`);
      expect(frames, k).toBe(0);
      expect(n.alive(), k).toBe(true);
    }
  });
  it('7d (v5.5b): a GROUNDED blade pushed toward a kerb never steps up into a hazard slab (the airborne-only guard; the grounded path as before)', () => {
    for (const k of ['killVolume', 'deepWater'] as const) {
      const level = flatLevel([solid(box3(0.4, 0, -5, 5, 0.36, 5))], [zone(k, box3(-2, 1.9, -5, 2, 2.02, 5))]);
      const w = setup([spawn(900, at(0, 0, 0), PI / 2)], at(-3, 0, 0), level);
      const n = w.ninjas[0];
      w.run(0.05);
      expect(n['grounded'], k).toBe(true);
      w.player.pos = at(-0.35, 0, 0);
      w.step();
      if (LOG) console.log(`[v5.5b kerb] ${k}: after one step x ${n.pos.x.toFixed(3)} y ${n.pos.y.toFixed(3)} alive ${n.alive()}`);
      expect(n.pos.y, k).toBeLessThan(0.05);
      expect(n.alive(), k).toBe(true);
      expect(w.sim.physics.inZone(n.bounds(), k), k).toBe(false);
    }
  });
  it('7e (v5.5b): a SQUAD-MATE pressing a rising launched blade toward a hazard slab — 0 hazard entries', () => {
    for (const k of ['killVolume', 'deepWater'] as const) {
      const w = setup([spawn(900, at(0, 0, 0), PI / 2), spawn(901, at(-4, 0, 0), PI / 2)], at(-8, 0, 6), flatLevel([], [zone(k, box3(0.4, 2.19, -5, 5, 2.35, 5))]));
      const n = w.ninjas.find((x) => x.id === 900)!;
      const mate = w.ninjas.find((x) => x.id === 901)!;
      w.run(0.05);
      n['health'].hp = 999;
      const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 8, knockback: 0, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
      h.launch = LAUNCH.vy;
      h.knockback = { x: 0, y: 0, z: 1.5 };
      deliverHit(w.ctx(), n, h);
      expect(n.debug().action, k).toBe('launched');
      let frames = 0;
      let pressed = 0;
      w.run(2, emptyInput(), () => {
        w.player.health.invuln = 5;
        const b = n.bounds();
        if (b.max.y > 2.19 && b.min.y < 1.6) {
          mate.pos.x = n.pos.x - 0.45;
          mate.pos.z = n.pos.z;
          pressed++;
        }
        if (n.alive() && w.sim.physics.inZone(n.bounds(), k)) frames++;
      });
      if (LOG) console.log(`[v5.5b mate] ${k}: pressed ${pressed} frames, overlap frames ${frames}, alive ${n.alive()}`);
      expect(pressed, k).toBeGreaterThan(3);
      expect(frames, k).toBe(0);
      expect(n.alive(), k).toBe(true);
    }
  });
  it('8b (lip 2): the DEFENSIVE BACK-STEP from a lip keeps the plain rule (the inward exception is the push\'s opt-in) — a hop inward travels as before', () => {
    const w = setup([spawn(900, at(0.29, 3, 0), -PI / 2)], at(-6, 3, -4), flatLevel([solid(box3(-10, 0, -5, 0, 3, 5))]));
    const n = w.ninjas[0];
    w.run(0.05);
    n.pos.x = 0.29;
    w.step();
    expect(n['grounded']).toBe(true);
    const x0 = n.pos.x;
    const h = makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0 });
    h.knockback = { x: -1, y: 0, z: 0 }; // the blow comes from the void side (+x): the hop goes inward (−x)
    deliverHit(w.ctx(), n, h);
    let ticks = 0;
    let travel = 0;
    for (let i = 0; i < 60 && n.debug().action === 'backstep'; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      ticks++;
      travel = Math.max(travel, Math.abs(n.pos.x - x0));
    }
    if (LOG) console.log(`[lip 2] back-step: ${ticks} ticks, travel ${travel.toFixed(3)} m, feet ${n.pos.y.toFixed(3)}`);
    expect(ticks).toBeGreaterThan(0);
    expect(ticks).toBeLessThanOrEqual(3);
    expect(travel).toBeLessThan(0.03);
    expect(n.pos.y).toBeGreaterThan(2.9);
  });
  it('8 (v5.6): a blade held on a 3 m ledge by its footprint (centre 0.29 m past the lip) can be pushed INWARD onto the deck; outward it still stops (drop limit)', () => {
    const push = (dx: number) => {
      const w = setup([spawn(900, at(0.29, 3, 0), PI)], at(-6, 3, -4), flatLevel([solid(box3(-10, 0, -5, 0, 3, 5))]));
      const n = w.ninjas[0];
      w.run(0.05);
      n.pos.x = 0.29;
      w.step();
      expect(n['grounded']).toBe(true);
      n['backstepCd'] = 99;
      const x0 = n.pos.x;
      const h = makeHit(w.player, n, { kind: 'sprintSlash', damage: 1, knockback: 0 });
      h.knockback = { x: dx, y: 0, z: 0 };
      deliverHit(w.ctx(), n, h);
      let minY = Infinity;
      let ext = 0;
      const planned = n.pushInfo()?.len ?? 0;
      // the PUSH only (while it lasts): signed travel along the blow (the alert blade walks on afterwards)
      for (let i = 0; i < 40 && n.pushInfo(); i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
        minY = Math.min(minY, n.pos.y);
        ext = Math.max(ext, (n.pos.x - x0) * Math.sign(dx));
      }
      return { moved: ext, minY, x: n.pos.x, planned };
    };
    const inward = push(-9);
    const outward = push(9);
    if (LOG) console.log(`[v5.6 lip] inward: planned ${inward.planned.toFixed(3)} m, pushed ${inward.moved.toFixed(3)} m; outward: planned ${outward.planned.toFixed(3)} m, pushed ${outward.moved.toFixed(3)} m, lowest feet ${outward.minY.toFixed(3)}`);
    expect(inward.moved).toBeGreaterThan(1.5);
    expect(inward.minY).toBeGreaterThan(2.9);
    expect(outward.minY).toBeGreaterThan(2.9);
    expect(outward.moved).toBeLessThan(0.1);
  });
  it('7 (v5.2): a launch whose descent is held by a hazard (the lift removed) is never teleported — the guard lets go after 0.3 s and it FALLS; never through a wall, onto a separate platform or into a body', () => {
    const launcher = (w: ReturnType<typeof setup>, n: NinjaActor) => {
      const h = makeHit(w.player, n, { kind: 'launcher' as HitKind, damage: 1, knockback: 0, heavy: true }) as ReturnType<typeof makeHit> & { launch?: number };
      h.launch = LAUNCH.vy;
      deliverHit(w.ctx(), n, h);
    };
    const cases: [string, Solid[], boolean][] = [
      ['wall across z 0.66–0.82', [solid(box3(-3, 0, 0.66, 3, 4, 0.82))], false],
      ['a separate platform across a gap', [solid(box3(1.6, 0, -3, 5, 1.2, 3))], false],
      ['a sitting blade at (0, 0, 1.50)', [], true],
    ];
    for (const [name, extra, body] of cases) {
      const spawns = [spawn(900, at(0, 3, 0), PI)];
      if (body) spawns.push(spawn(950, at(0, 0, 1.5), PI, { rest: 'sit' }));
      const w = setup(spawns, at(0, 3, -1.6), flatLevel(extra, [zone('killVolume', box3(-1.2, -1, -1.2, 1.2, 1, 1.2))]));
      w.sim.physics.setDynamicSolids([{ ...solid(box3(-1.5, 0, -1.5, 1.5, 3, 1.5), 'wood'), tag: 'lift' }]);
      w.run(0.05);
      const n = w.ninjas.find((x) => x.id === 900)!;
      const x0 = { ...n.pos };
      launcher(w, n);
      w.sim.physics.setDynamicSolids([]); // the lift vanishes
      let maxXZ = 0;
      let overlap = false;
      let launchedFor = 0;
      const other = w.ninjas.find((x) => x.id === 950);
      w.run(3, emptyInput(), () => {
        w.player.health.invuln = 5;
        maxXZ = Math.max(maxXZ, distXZ(n.pos, x0));
        if (other && n.alive()) overlap ||= boxesOverlapT(n.bounds(), other.bounds());
        if (n.alive() && n.debug().action === 'launched') launchedFor += 1 / 60;
      });
      if (LOG) console.log(`[v5.2 launch] ${name}: max horizontal ${maxXZ.toFixed(3)} m, launched for ${launchedFor.toFixed(2)} s, alive ${n.alive()}`);
      expect(maxXZ, name).toBeLessThan(0.05); // no drift here (straight up): never moved sideways
      expect(overlap, name).toBe(false);
      expect(launchedFor, name).toBeLessThan(0.72 * 2 + 0.3 + 0.6); // the launch + the 0.3 s hold + the fall
    }
  });

});
