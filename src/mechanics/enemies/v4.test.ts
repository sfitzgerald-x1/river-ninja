// Enemies v4 (plan §11.3): reactions to the player's new base moves — the SLIDE ATTACK's leg cut ('legSweep': a blade is
// knocked down per shared KNOCKDOWN) and the SPRINT ATTACK ('sprintSlash': a push along the attacker's heading) — and
// PHASE (an untargetable, phased player: lost like a broken line of sight; a phased attacker may assassinate).
import { afterEach, describe, expect, it } from 'vitest';
import type { HitKind, Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { KNOCKDOWN, NINJA } from '../shared/tuning';
import { NINJA_AI, NinjaActor, squadFor } from './index';
import { slashReach, TACTICS } from './tactics';
import { at, flatLevel, setup, solid, spawn, zone } from './testkit';

const PI = Math.PI;
type W = ReturnType<typeof setup>;
const base = { ...TACTICS };
afterEach(() => Object.assign(TACTICS, base));
const LOG = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.V4_LOG === '1';

const kindOf = (k: 'legSweep' | 'sprintSlash') => k as unknown as HitKind;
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

// keep the imports honest for the phase block below
void scriptedInput;
