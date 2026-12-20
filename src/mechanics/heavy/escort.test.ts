// H-ESCORT: heavies fighting beside a boss (the Dragon Empress's two guards). A STUB boss actor in the squad is enough
// here (the Empress coder re-measures with the real one): it is a living, engaged `kind 'shogun'` BossActor in the
// heavies' group. Hold band without a token, alternation with a token rest, fire discipline, no stall — and a heavy with
// no boss in its squad behaves EXACTLY as before (determinism hash of a gate fight, recorded before the change).
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { squadFor } from '../enemies';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { fireField } from '../shared/fire';
import { HEAVY } from '../shared/tuning';
import { gateFightHash } from './gatehash';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn, type World } from './testkit';
import { box3 } from '../../core/math';

const E = HEAVY.escort;
const steps = (s: number) => Math.round(s / FIXED_DT);

/** A stand-in boss: engaged, alive, in group 1, standing still (it holds one melee token, as the Empress does). */
class StubBoss implements Actor {
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId = 1;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  engaged = true;
  constructor(readonly id: number, public pos: Vec3) {}
  bounds() {
    return bodyBox({ pos: this.pos, radius: 0.45, height: 2 });
  }
  alive() {
    return true;
  }
  update() {}
  receiveHit() {
    return NO_HIT;
  }
  hp() {
    return 100;
  }
  maxHp() {
    return 100;
  }
  awareness() {
    return 'alert' as const;
  }
  canBeAssassinatedBy() {
    return false;
  }
  notice() {}
  bossInfo() {
    return { name: 'Stub Empress', fortId: -1, engaged: this.engaged, phase: 1, boss: 'dragonEmpress' as const };
  }
  view(): CharacterView {
    return { id: this.id, kind: 'shogun', pos: { ...this.pos }, vel: { ...this.vel }, yaw: this.yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 2, hp: 100, maxHp: 100, invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null };
  }
}

/** Two heavies + a stub boss (holding one token) around a player at the origin; everyone alerted. */
function escortWorld(opts: { holdToken?: boolean; boss?: boolean } = {}) {
  const w = setup([spawn(301, at(-3, 0, 7), Math.PI), spawn(302, at(3, 0, 7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
  const boss = new StubBoss(900, at(0, 0, 9));
  if (opts.boss !== false) w.sim.add(boss);
  w.run(0.05);
  for (const h of w.heavies) alertOn(w, h as never);
  const sq = squadFor(w.sim.physics, 1);
  if (opts.boss !== false && opts.holdToken !== false) {
    sq.join(boss as never);
    sq.requestMelee(boss.id); // the Empress holds one of the two tokens while engaged
  }
  return { w, boss, sq };
}
const windups = (w: World) => w.heavies.filter((h) => h.alive() && h.view().anim === 'windup');

describe('H-ESCORT: heavies beside a boss', () => {
  it(`without a token a guard HOLDS ${E.holdMin}–${E.holdMax} m and never comes closer than ${E.crowdMin} m (20 s)`, () => {
    // one guard; both melee tokens held by stub members (the boss + a second stand-in); a player who is not knocked about
    const w = setup([spawn(302, at(3, 0, 7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 9));
    const other = new StubBoss(901, at(-14, 0, 14));
    w.sim.add(boss);
    w.sim.add(other);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const sq = squadFor(w.sim.physics, 1);
    for (const b of [boss, other]) {
      sq.join(b as never);
      sq.requestMelee(b.id);
    }
    const h = w.heavies[0];
    let closest = Infinity;
    let inBand = 0;
    let n = 0;
    w.run(20, undefined, () => {
      const d = distXZ(h.pos, w.player.pos);
      closest = Math.min(closest, d);
      if (w.sim.time > 4) {
        n++;
        if (d >= E.holdMin - 0.6 && d <= E.holdMax + 0.6) inBand++;
      }
    });
    console.log(`[escort] no-token guard: closest ${closest.toFixed(2)} m, in the band ${((inBand / n) * 100).toFixed(0)} % after 4 s, tells ${w.events('enemyTelegraph').length}`);
    expect(closest).toBeGreaterThanOrEqual(E.crowdMin);
    expect(inBand / n).toBeGreaterThan(0.95);
    expect(w.events('enemyTelegraph').length).toBe(0);
  });

  it(`alternation: never two guards winding up at once; ≥ ${E.tokenRest} s between a guard's recovery and its next request; both get turns`, () => {
    const { w } = escortWorld();
    const requests = new Map<number, number[]>();
    const recovers = new Map<number, number[]>();
    const prev = new Map<number, string>();
    let worst = 0;
    w.run(40, undefined, () => {
      worst = Math.max(worst, windups(w).length);
      for (const h of w.heavies) {
        const a = h.view().anim;
        const was = prev.get(h.id) ?? '';
        if (a === 'windup' && was !== 'windup') (requests.get(h.id) ?? requests.set(h.id, []).get(h.id)!).push(w.sim.time);
        if (was === 'recover' && a !== 'recover') (recovers.get(h.id) ?? recovers.set(h.id, []).get(h.id)!).push(w.sim.time);
        prev.set(h.id, a);
      }
    });
    let minRest = Infinity;
    for (const [id, recs] of recovers) {
      for (const r of recs) {
        const next = (requests.get(id) ?? []).find((t) => t > r);
        if (next !== undefined) minRest = Math.min(minRest, next - r);
      }
    }
    console.log(`[escort] alternation: wind-ups ${[...requests].map(([id, t]) => `${id}:${t.length}`).join(' ')}, worst simultaneous ${worst}, shortest rest ${minRest.toFixed(2)} s`);
    expect(worst).toBeLessThanOrEqual(1);
    expect(minRest).toBeGreaterThanOrEqual(E.tokenRest - FIXED_DT - 1e-9);
    for (const h of w.heavies) expect((requests.get(h.id) ?? []).length).toBeGreaterThan(0);
  });

  it('fire lit under a guard: it leaves within 1.5 s and never re-enters', () => {
    const { w } = escortWorld();
    w.run(3);
    const h = w.heavies[0];
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: { ...h.pos }, radius: 2.2, duration: 30, hitKind: 'enemyFire' });
    let leftAt = -1;
    let reentered = 0;
    const t0 = w.sim.time;
    w.run(8, undefined, () => {
      const burning = fire.burns(w.ctx(), h.pos, 'player');
      if (leftAt < 0 && !burning) leftAt = w.sim.time - t0;
      else if (leftAt >= 0 && burning) reentered++;
    });
    console.log(`[escort] fire under a guard: out after ${leftAt.toFixed(2)} s, re-entries ${reentered} frames`);
    expect(leftAt).toBeGreaterThanOrEqual(0);
    expect(leftAt).toBeLessThanOrEqual(1.5);
    expect(reentered).toBe(0);
  });

  it(`a player standing in fire with a guard 1 m away: the guard backs to ≥ ${E.fireClear} m and starts no strike; 10 s in fire never struck, struck again within 2.5 s of leaving`, () => {
    const { w, sq } = escortWorld({ holdToken: false });
    const fire = fireField(w.sim.physics);
    const id = fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, 0), radius: 2.2, duration: 60, hitKind: 'enemyFire' });
    // the burn ticks would kill the stub: make it fire-proof (the test is about the guards' blades)
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: { kind: string }, c: SimContext) => unknown }).receiveHit = (h, c) => (h.kind === 'enemyFire' ? NO_HIT : real(h as never, c));
    const h = w.heavies[0];
    Object.assign(h.pos, { x: 1, y: 0, z: 0 });
    const t0 = w.sim.time;
    let tellsInFire = 0;
    let closest = Infinity;
    w.run(10, undefined, () => {
      tellsInFire += w.events('enemyTelegraph').filter((e) => e.time === w.sim.time - FIXED_DT || e.time === w.sim.time).length > 0 && windups(w).some((x) => x.view().animProgress < 0.05) ? 1 : 0;
      if (w.sim.time - t0 > 1.0) closest = Math.min(closest, ...w.heavies.map((x) => distXZ(x.pos, w.player.pos)));
    });
    const strikesInFire = w.events('hit', (p) => p.targetId === w.player.id && (p.kind as string) === 'enemySlash').length;
    const telesInFire = w.events('enemyTelegraph').filter((e) => e.time > t0 + 0.05).length;
    console.log(`[escort] player in fire 10 s: strikes ${strikesInFire}, tells ${telesInFire}, closest guard after 1 s ${closest.toFixed(2)} m`);
    expect(strikesInFire).toBe(0);
    expect(telesInFire).toBe(0);
    expect(closest).toBeGreaterThanOrEqual(E.fireClear);
    void tellsInFire;
    // he steps out of the fire: struck again within 2.5 s
    if (id !== null) fire.quench(w.ctx(), id);
    const t1 = w.sim.time;
    w.run(4);
    const after = w.events('enemyTelegraph').filter((e) => e.time >= t1);
    const firstStrike = w.events('hit', (p) => p.targetId === w.player.id && (p.kind as string) === 'enemySlash').find((e) => e.time >= t1);
    console.log(`[escort] after leaving the fire: first tell ${after.length ? (after[0].time - t1).toFixed(2) : '–'} s, first strike ${firstStrike ? (firstStrike.time - t1).toFixed(2) : '–'} s`);
    expect(firstStrike).toBeDefined();
    expect(firstStrike!.time - t1).toBeLessThanOrEqual(2.5);
    void sq;
  });

  it('no stall: a guard always holds a legal point; cornered guards do not jitter (worst stall reported)', () => {
    // the player backs the fight into a corner of the level: guards must find hold points without oscillating
    const { w } = escortWorld();
    let jitter = 0;
    let worstStill = 0;
    const still = new Map<number, number>();
    const lastV = new Map<number, number>();
    w.run(20, (t) => {
      const i = emptyInput();
      if (t < 8) i.down.back = true; // retreat towards the level's edge
      return i;
    }, () => {
      for (const h of w.heavies) {
        const v = Math.hypot(h.vel.x, h.vel.z);
        const lv = lastV.get(h.id) ?? 0;
        if (v > 0.5 && lv > 0.5) {
          // direction reversal frame to frame = jitter
          const prevDir = (h as unknown as { _pd?: number })._pd;
          const dir = Math.atan2(h.vel.x, h.vel.z);
          if (prevDir !== undefined && Math.abs(((dir - prevDir + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 2.6) jitter++;
          (h as unknown as { _pd?: number })._pd = dir;
        }
        lastV.set(h.id, v);
        const d = distXZ(h.pos, w.player.pos);
        const ok = d >= E.crowdMin - 0.05;
        still.set(h.id, ok ? 0 : (still.get(h.id) ?? 0) + 1);
        worstStill = Math.max(worstStill, still.get(h.id)!);
      }
    });
    console.log(`[escort] no stall: direction reversals ${jitter}, worst run of frames inside crowdMin ${worstStill}`);
    expect(jitter).toBeLessThanOrEqual(6);
  });

  it('B1 (H-ESCORT 2): a stalled approach gives its uncommitted token back — guards at z 12 and −9, a fire patch at z 8.8: both guards wind up', () => {
    const w = setup([spawn(301, at(0, 0, 12), Math.PI), spawn(302, at(0, 0, -9), 0)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(6, 0, 4));
    w.sim.add(boss);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    for (const h of w.heavies) alertOn(w, h as never);
    const sq = squadFor(w.sim.physics, 1);
    sq.join(boss as never);
    sq.requestMelee(boss.id);
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, 8.8), radius: 2, duration: 60, hitKind: 'enemyFire' });
    const held = new Map<number, number>();
    w.run(30, undefined, () => {
      for (const h of w.heavies) if (sq.melee.has(h.id)) held.set(h.id, (held.get(h.id) ?? 0) + 1);
    });
    const tells = new Map<number, number>();
    for (const e of w.events('enemyTelegraph')) tells.set(e.p.enemyId as number, (tells.get(e.p.enemyId as number) ?? 0) + 1);
    console.log(`[escort] stalled approach: token frames ${[...held].map(([id, n]) => `${id}:${n}`).join(' ')} of 1800, wind-ups ${[...tells].map(([id, n]) => `${id}:${n}`).join(' ')}`);
    expect(tells.get(302) ?? 0).toBeGreaterThan(0);
    expect(held.get(301) ?? 0).toBeLessThan(1800 * 0.5);
  });

  it('B1: fire lit under the token holder: the token goes back (the other guard can ask)', () => {
    const { w, sq } = escortWorld();
    let holder = undefined as (typeof w.heavies)[number] | undefined;
    for (let i = 0; i < 600 && !holder; i++) {
      w.step();
      holder = w.heavies.find((h) => sq.melee.has(h.id) && (h.debug() as unknown as { action: string }).action === 'none');
    }
    expect(holder).toBeDefined(); // an uncommitted token holder was found
    if (!holder) return;
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: { ...holder.pos }, radius: 2.2, duration: 30, hitKind: 'enemyFire' });
    w.run(0.5);
    expect(sq.melee.has(holder.id) && holder.view().anim !== 'windup').toBe(false);
  });

  it('B2: a fire patch halfway along the thrust lane — no thrust through it (selection and lunge stop at the boundary)', () => {
    const w = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(8, 0, 8));
    w.sim.add(boss);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, 2.5), radius: 0.8, duration: 60, hitKind: 'enemyFire' });
    const real = w.player.receiveHit.bind(w.player);
    (w.player as unknown as { receiveHit: (h: { kind: string }, c: SimContext) => unknown }).receiveHit = (h, c) => (h.kind === 'enemyFire' ? NO_HIT : real(h as never, c));
    let inFire = 0;
    w.run(6, undefined, () => {
      if (fireField(w.sim.physics).burns(w.ctx(), w.heavies[0].pos, 'player')) inFire++;
    });
    const thrustHits = w.events('hit', (p) => p.targetId === w.player.id && (p.kind as string) === 'enemySlash');
    console.log(`[escort] thrust vs fire: frames in fire ${inFire}, slashes landed ${thrustHits.length}`);
    expect(inFire).toBe(0);
  });

  it('B2\' (H-ESCORT 3): fire lit under an ACTIVE lunge stops it at once — no further travel in fire, no hit beyond its reach', () => {
    const w = setupReal([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(8, 0, 8));
    w.sim.add(boss);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const h = w.heavies[0];
    expect((h as unknown as { debugStartAttack(k: string, c: SimContext): boolean }).debugStartAttack('thrust', w.ctx())).toBe(true);
    const act = () => (h.debug() as unknown as { action: string }).action;
    for (let i = 0; i < 120 && act() !== 'active'; i++) w.step();
    w.step(); // the first active step
    const zIgnite = h.pos.z;
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, zIgnite - 1.95), radius: 2.2, duration: 30, hitKind: 'enemyFire' });
    const tIgnite = w.sim.time;
    let travelInFire = 0;
    let last = { ...h.pos };
    w.run(1.0, undefined, () => {
      if (fireField(w.sim.physics).burns(w.ctx(), last, 'player') && act() === 'active') travelInFire += distXZ(last, h.pos);
      last = { ...h.pos };
    });
    const hits = w.events('hit', (p) => p.attackerId === 301 && p.targetId === w.player.id).filter((e) => e.time >= tIgnite);
    console.log(`[escort] lunge ignition at z ${zIgnite.toFixed(2)}: travel in fire after it ${travelInFire.toFixed(3)} m, hits ${hits.length}`);
    expect(travelInFire).toBeLessThan(1e-6);
    expect(hits.length).toBe(0); // the player (4.5 m away) is beyond the stopped blade's reach
  });

  it('S-B1: in range with the token but every strike denied (a squad reservation), it gives the token back within 0.6 s', () => {
    const w = setup([spawn(301, at(0, 0, 2.4), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(6, 0, 6));
    const other = new StubBoss(901, at(-14, 0, 14));
    w.sim.add(boss);
    w.sim.add(other);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const sq = squadFor(w.sim.physics, 1);
    sq.join(boss as never);
    sq.join(other as never);
    sq.requestMelee(other.id); // one token held elsewhere: the guard can take only the other
    let held = 0;
    w.run(12, undefined, () => {
      sq.reserveSlash(boss.id, w.sim.time + 0.7); // the boss's landing keeps every strike of the guard denied
      if (sq.melee.has(301)) held++;
    });
    console.log(`[escort] denied strikes: token held ${held} of 720 frames, wind-ups ${w.events('enemyTelegraph').length}`);
    expect(held).toBeLessThan(720 * 0.5);
  });

  it('S-S2: a 1.7 m corridor ending at z 3.60, a token-less guard 2.35 m from a stationary player: it retreats to ≥ crowdMin', () => {
    const solids = [solid(box3(-1.85, 0, -20, -0.85, 3, 4.6)), solid(box3(0.85, 0, -20, 1.85, 3, 4.6)), solid(box3(-0.85, 0, 3.6, 0.85, 3, 4.6))];
    const w = setup([spawn(302, at(0, 0, 2.35), Math.PI)], at(0, 0, 0), flatLevel(solids), 0);
    const boss = new StubBoss(900, at(0, 0, -12));
    const other = new StubBoss(901, at(0, 0, -15));
    w.sim.add(boss);
    w.sim.add(other);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const sq = squadFor(w.sim.physics, 1);
    for (const b of [boss, other]) {
      sq.join(b as never);
      sq.requestMelee(b.id);
    }
    w.run(10);
    const d = distXZ(w.heavies[0].pos, w.player.pos);
    console.log(`[escort] short corridor: ${d.toFixed(2)} m after 10 s`);
    expect(d).toBeGreaterThanOrEqual(E.crowdMin - 0.06);
  });

  it('S-S4: a wall at x ≥ 1 and a kill volume at x ≤ 0, z ≥ 1.51: walking along the wall, its resolved footprint never enters the volume', () => {
    const level = flatLevel([solid(box3(1, 0, -6, 2, 3, 12))]);
    level.zones.push({ id: 7002, kind: 'killVolume', box: box3(-6, -1, 1.51, 0, 3, 12) });
    const w = setup([spawn(301, at(0.5, 0.001, 1), 0)], at(0.5, 0, 7), level, 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    w.run(6);
    expect(w.heavies[0].alive()).toBe(true);
  });

  it('S1: a heavy in ANOTHER group of the same fort is not an escort', () => {
    const w = setup([spawn(301, at(-3, 0, 7), Math.PI, 'heavy', { groupId: 2, fortId: 5 })], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 9));
    (boss as unknown as { bossInfo: () => object }).bossInfo = () => ({ name: 's', fortId: 5, engaged: true, phase: 1, boss: 'dragonEmpress' });
    w.sim.add(boss);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    w.run(0.5);
    expect((w.heavies[0] as unknown as { escortBoss: unknown }).escortBoss).toBeNull();
  });

  it('S2: in a 1.7 m-wide corridor a token-less guard 2.35 m from a stationary player backs off to ≥ crowdMin along the corridor', () => {
    const solids = [solid(box3(-0.85 - 1, 0, -20, -0.85, 3, 20)), solid(box3(0.85, 0, -20, 0.85 + 1, 3, 20))];
    const w = setup([spawn(302, at(0, 0, 2.35), Math.PI)], at(0, 0, 0), flatLevel(solids), 0);
    const boss = new StubBoss(900, at(0, 0, 12));
    const other = new StubBoss(901, at(0, 0, -15));
    w.sim.add(boss);
    w.sim.add(other);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const sq = squadFor(w.sim.physics, 1);
    for (const b of [boss, other]) {
      sq.join(b as never);
      sq.requestMelee(b.id);
    }
    w.run(6);
    const d = distXZ(w.heavies[0].pos, w.player.pos);
    console.log(`[escort] corridor retreat: ${d.toFixed(2)} m after 6 s`);
    expect(d).toBeGreaterThanOrEqual(E.crowdMin - 0.05);
  });

  it('S3 (HEAVY-GUARD): the riposte is a strike like any other — no thrust follows it, and the token rest starts after its recovery', () => {
    const w = setup([spawn(301, at(0, 0, 4), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(6, 0, 6));
    w.sim.add(boss);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const h = w.heavies[0] as unknown as { debugStartAttack(k: string, c: SimContext): boolean; escortRestUntil: number };
    w.run(0.2);
    expect(h.debugStartAttack('shove', w.ctx())).toBe(true);
    let recoverEnd = -1;
    let prev = '';
    w.run(1.6, undefined, () => {
      const a = w.heavies[0].view().anim;
      if (recoverEnd < 0 && prev === 'recover' && a !== 'recover') recoverEnd = w.sim.time;
      prev = a;
    });
    expect(w.events('enemyTelegraph', (p) => p.kind === 'thrust')).toHaveLength(0);
    expect(recoverEnd).toBeGreaterThan(0);
    expect(h.escortRestUntil).toBeGreaterThanOrEqual(recoverEnd + HEAVY.escort.tokenRest - 0.05);
  });

  it('S4: pushed toward a kill volume 0.5 m behind it, a heavy\'s footprint never enters it (it does not die)', () => {
    const level = flatLevel();
    level.zones.push({ id: 7001, kind: 'killVolume', box: box3(-4, -1, 2.51, 4, 3, 6) });
    const w = setup([spawn(301, at(0, 0, 2.0), Math.PI)], at(0, 0, 0.5), level, 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    // shove it backwards repeatedly (a sprinting player's push, by separation)
    w.run(2, undefined, () => {
      w.player.pos.z = Math.min(w.heavies[0].pos.z - 0.6, w.player.pos.z + 0.05);
    });
    expect(w.heavies[0].alive()).toBe(true);
  });

  it('without a boss in the squad a heavy behaves EXACTLY as before (gate-fight hashes, traced up to the player\u2019s first death)', () => {
    // re-pinned once (was 9d6beede / a05db663 over the full 20 s): the traces now end before the player's first death
    // (≈ 5.5 s), so the classes' post-death stand-downs (B-RESUME / E-RESUME) are not part of this fingerprint
    // re-pinned DELIBERATELY for HEAVY-GUARD (was bf451e / 27d7ec5b): the road heavy's front guard, riposte and turn
    // rates changed his gate fight by design; escort-specific changes must still never move these
    // PER PLATFORM (the bandit's cross-platform finding: one Math.acos result differs by a bit between macOS arm64 and
    // Linux x64 in a long sim): darwin-arm64 pinned locally; any other platform checks only that the fight replays
    // identically in-process and logs its values (a one-line pin once CI reports them)
    // re-pinned DELIBERATELY for THE SLICE (the user's "rush attacks … end in a slice"; HEAVY_V2.thrust.cut): this gate
    // fight has one heavy thrust (its tell at 2.12 s, stub and real), which now carries no blade while it lunges and cuts
    // at the stop (was 9121332a / ee0e8e)
    // (re-pinned for the heavy's 1.1 s recovery after the finisher — the Lead's ruling: the player's opening after the cut
    // ≥ main's; this gate fight has one thrust; was 66503902 / 51168402)
    const PINS: Record<string, readonly [string, string]> = { 'darwin-arm64': ['7f17fb59', 'd374b0fb'] };
    const proc = (globalThis as { process?: { platform?: string; arch?: string } }).process;
    const platform = `${proc?.platform ?? '?'}-${proc?.arch ?? '?'}`;
    const got = [gateFightHash(false), gateFightHash(true)] as const;
    const pins = PINS[platform];
    if (pins) expect(got, `gate-fight hashes on ${platform}: [${got.join(', ')}] (pinned [${pins.join(', ')}])`).toEqual(pins);
    else {
      console.log(`[heavy] gate-fight hashes on ${platform}: ${got.join(' ')} (no pins for this platform)`);
      expect([gateFightHash(false), gateFightHash(true)]).toEqual([...got]);
    }
  }, 120_000);

  it('a disengaged boss does not make an escort', () => {
    const { w, boss } = escortWorld();
    boss.engaged = false;
    w.run(1);
    for (const h of w.heavies) expect((h as unknown as { escortBoss: unknown }).escortBoss).toBeNull();
    void steps;
  });
});

describe('job 3.1: the escort follow-ups', () => {
  it('S2: the corridor ends at z 3.43 — the refined retreat goal is KEPT (the guard reaches the end, ≈ 2.93 m)', () => {
    const solids = [solid(box3(-1.85, 0, -20, -0.85, 3, 4.6)), solid(box3(0.85, 0, -20, 1.85, 3, 4.6)), solid(box3(-0.85, 0, 3.43, 0.85, 3, 4.6))];
    const w = setup([spawn(302, at(0, 0, 2.35), Math.PI)], at(0, 0, 0), flatLevel(solids), 0);
    const boss = new StubBoss(900, at(0, 0, -12));
    const other = new StubBoss(901, at(0, 0, -15));
    w.sim.add(boss);
    w.sim.add(other);
    (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => NO_HIT;
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const sq = squadFor(w.sim.physics, 1);
    for (const b of [boss, other]) {
      sq.join(b as never);
      sq.requestMelee(b.id);
    }
    w.run(10);
    const d = distXZ(w.heavies[0].pos, w.player.pos);
    console.log(`[escort] corridor ending at 3.43: ${d.toFixed(2)} m after 10 s`);
    expect(d).toBeGreaterThanOrEqual(2.85);
  });

  it('HOOK: its boss DEFEATED one frame before the active frame of a strike — nothing is delivered; it stands down for good (control: it lands)', () => {
    const run = (defeat: boolean) => {
      const w = setup([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      const boss = new StubBoss(900, at(0, 0, 9));
      w.sim.add(boss);
      w.run(0.05);
      alertOn(w, w.heavies[0] as never);
      const h = w.heavies[0] as unknown as { debugStartAttack(id: string, c: SimContext): boolean; debug(): { action: string }; actionT: number };
      expect(h.debugStartAttack('sweep', w.ctx())).toBe(true);
      while (h.debug().action === 'windup' && (HEAVY.sweep.telegraph - h.actionT) / FIXED_DT > 1.01) w.step();
      const t0 = w.sim.time;
      if (defeat) {
        boss.engaged = false;
        (boss as unknown as { alive: () => boolean }).alive = () => false;
        w.ctx().events.emit('bossDefeated', { enemyId: boss.id, fortId: -1, boss: 'dragonEmpress' });
      }
      w.run(defeat ? 6 : 1);
      return { w, t0, hits: w.events('hit', (p) => p.attackerId === 301 && p.targetId === w.player.id).filter((e) => e.time >= t0 - 1e-9) };
    };
    expect(run(false).hits.length).toBeGreaterThan(0); // the control: that strike lands
    const { w, t0, hits } = run(true);
    expect(hits.length).toBe(0);
    expect(w.events('enemyTelegraph').filter((e) => e.time > t0 + 1e-9).length).toBe(0);
    expect(['idle', 'walk']).toContain(w.heavies[0].view().anim);
  });

  it('HOOK: its boss DISENGAGES (an encounter reset) — both guards are back at their posts with full HP and poise, unaware', () => {
    const { w, boss } = escortWorld();
    w.run(1.5);
    for (const x of w.heavies) (x as unknown as { health: { hp: number } }).health.hp = 40;
    w.ctx().events.emit('bossDisengaged', { enemyId: boss.id, fortId: -1 });
    boss.engaged = false;
    w.player.pos.z = -30; // the player is gone
    w.run(8);
    const posts = [at(-3, 0, 7), at(3, 0, 7)];
    w.heavies.forEach((x, i) => {
      expect(distXZ(x.pos, posts[i])).toBeLessThan(0.6);
      expect(x.hp()).toBe(x.maxHp());
      expect((x as unknown as { poise: number }).poise).toBe(HEAVY.poise);
      expect(x.awareness()).toBe('unaware');
    });
  });

  it('HOOK (called by the boss): standDown(ctx) mid wind-up delivers nothing; standDown(ctx, { restore: true }) → post, full HP and poise, unaware', () => {
    const w = setup([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 9));
    w.sim.add(boss);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const h = w.heavies[0] as unknown as { debugStartAttack(id: string, c: SimContext): boolean; standDown(c: SimContext, o?: { restore?: boolean }): void; health: { hp: number } };
    expect(typeof h.standDown).toBe('function');
    expect(h.debugStartAttack('sweep', w.ctx())).toBe(true);
    w.run(HEAVY.sweep.telegraph - 2 * FIXED_DT);
    const t0 = w.sim.time;
    h.standDown(w.ctx());
    w.run(3);
    expect(w.events('hit', (p) => p.attackerId === 301 && p.targetId === w.player.id).filter((e) => e.time >= t0 - 1e-9).length).toBe(0);
    h.health.hp = 30;
    h.standDown(w.ctx(), { restore: true });
    w.player.pos.z = -30;
    w.run(6);
    const x = w.heavies[0];
    expect(distXZ(x.pos, at(0, 0, 2.2))).toBeLessThan(0.6);
    expect(x.hp()).toBe(x.maxHp());
    expect((x as unknown as { poise: number }).poise).toBe(HEAVY.poise);
    expect(x.awareness()).toBe('unaware');
  });
});

describe('job 3.2: the stood-down guard', () => {
  it('B3: its boss defeated during its alert flourish, in a 1.3 m doorway 4 m from its post — it still walks home', () => {
    const level = flatLevel([solid(box3(-5, 0, 2.9, -0.65, 3, 3.1)), solid(box3(0.65, 0, 2.9, 5, 3, 3.1))]);
    const w = setup([spawn(301, at(0, 0, 7), Math.PI)], at(0, 0, -4), level, 0);
    const boss = new StubBoss(900, at(0, 0, 12));
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0];
    Object.assign(h.pos, { x: 0, y: 0.001, z: 3.0 }); // in the doorway, its post 4 m away
    alertOn(w, h as never);
    w.step();
    expect((h as unknown as { flourish: number }).flourish).toBeGreaterThan(0);
    (h as unknown as { standDown(c: SimContext): void }).standDown(w.ctx());
    w.run(8);
    expect(distXZ(h.pos, at(0, 0, 7))).toBeLessThan(0.6);
  });
  it('S1: stood down mid-thrust at z 3.75 with a patch at z 4.30 on the way to its post (z 5): 0 frames in fire', () => {
    const w = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 12));
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as { pos: Vec3; debugStartAttack(id: string, c: SimContext): boolean; standDown(c: SimContext): void; debug(): { action: string } };
    alertOn(w, h as never);
    Object.assign(h.pos, { x: 0, y: 0.001, z: 3.75 });
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, 4.3), radius: 0.45, duration: 30, hitKind: 'enemyFire' });
    h.debugStartAttack('thrust', w.ctx());
    for (let i = 0; i < 60 && h.debug().action === 'windup'; i++) w.step();
    h.standDown(w.ctx());
    let inFire = 0;
    for (let i = 0; i < 360; i++) {
      w.step();
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
    }
    expect(inFire).toBe(0);
  });
});

describe('job 3.3: a stood-down guard and fire on its way home', () => {
  it('a persistent 0.45 m patch on the direct path to its post: after 3 s at the edge it sidesteps round and gets home, never in fire', () => {
    const w = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, -6), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 14));
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as { pos: Vec3; standDown(c: SimContext): void };
    alertOn(w, h as never);
    Object.assign(h.pos, { x: 0, y: 0.001, z: 2.5 });
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(0, 0, 3.6), radius: 0.45, duration: 60, hitKind: 'enemyFire' });
    h.standDown(w.ctx());
    let inFire = 0;
    let home = -1;
    for (let i = 0; i < Math.round(12 / FIXED_DT) && home < 0; i++) {
      w.step();
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
      if (distXZ(h.pos, at(0, 0, 5)) < 0.6) home = w.sim.time;
    }
    console.log(`[escort] stood-down guard home past a persistent patch at ${home.toFixed(2)} s`);
    expect(inFire).toBe(0);
    expect(home).toBeGreaterThan(0);
  });
});

describe('job 3.6: escorts under a latched reset', () => {
  type G = { pos: Vec3; poise: number; health: { hp: number }; standDown(c: SimContext, o?: { restore?: boolean }): void; setHitFilter(fn: ((hit: import('../../core/contract').HitInfo, c: SimContext) => boolean) | null): void; awareness(): string; hp(): number };
  const shot = (w: World, h: unknown, kind: 'shuriken' | 'swipe') =>
    deliverHit(w.ctx(), h as never, makeHit(w.player as never, h as never, { kind, damage: kind === 'shuriken' ? 6 : 10, poiseDamage: kind === 'shuriken' ? 4 : 8, heavy: false, knockback: 0 }));
  it('(a) a boss hit filter: a refused shuriken leaves HP, poise and awareness untouched (one deflect) and the guard keeps walking home; an allowed blade hit lands; cleared → ordinary', () => {
    const w = setup([spawn(301, at(-4, 0, 6), Math.PI)], at(-4, 0, -14), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 14));
    boss.engaged = false; // a latched reset: the boss has disengaged
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as G;
    expect(typeof h.setHitFilter).toBe('function');
    Object.assign(h.pos, { x: -4, y: 0.001, z: 1 });
    h.standDown(w.ctx(), { restore: true }); // walking home, unaware
    h.setHitFilter((hit) => hit.kind === 'shuriken'); // (the Empress will refuse the latched player's thrown hits)
    w.run(0.3);
    const hp0 = h.hp();
    const poise0 = h.poise;
    const d0 = distXZ(h.pos, at(-4, 0, 6));
    const deflects0 = w.events('deflect').length;
    const r = shot(w, h, 'shuriken');
    expect(r.applied).toBe(false);
    expect(w.events('deflect').length).toBe(deflects0 + 1);
    w.run(0.5);
    expect(h.hp()).toBe(hp0);
    expect(h.poise).toBe(poise0);
    expect(h.awareness()).toBe('unaware');
    expect(distXZ(h.pos, at(-4, 0, 6))).toBeLessThan(d0 - 0.5); // still walking home
    expect(shot(w, h, 'swipe').applied).toBe(true); // the filter refuses only what the boss decides
    expect(h.hp()).toBeLessThan(hp0);
    h.setHitFilter(null);
    const hp1 = h.hp();
    expect(shot(w, h, 'shuriken').applied).toBe(true);
    expect(h.hp()).toBeLessThan(hp1);
  });
  it('(a) a full reset (restore) clears the filter', () => {
    const w = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, -14), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 14));
    boss.engaged = false; // a latched reset: the boss has disengaged
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as G;
    h.setHitFilter(() => true);
    expect(shot(w, h, 'swipe').applied).toBe(false);
    h.standDown(w.ctx(), { restore: true });
    Object.assign(w.player.pos, { x: 0, y: 0, z: 7 }); // from behind (HEAVY-GUARD: his closed front deflects a light hit)
    expect(shot(w, h, 'swipe').applied).toBe(true);
  });
  it('(b) restored at (−4, 0, 2), its post (−4, 0, 6), a surviving foreign patch at (−4, 0, 4): on its post within 8 s, 0 frames in fire', () => {
    const w = setup([spawn(301, at(-4, 0, 6), Math.PI)], at(4, 0, -14), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 14));
    boss.engaged = false; // a latched reset: the boss has disengaged
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as G;
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(-4, 0, 4), radius: 0.45, duration: 60, hitKind: 'enemyFire' });
    h.standDown(w.ctx(), { restore: true });
    let inFire = 0;
    let home = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(8 / FIXED_DT) && home < 0; i++) {
      w.step();
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
      if (distXZ(h.pos, at(-4, 0, 6)) < 0.6) home = w.sim.time - t0;
    }
    console.log(`[escort] restored guard home past a surviving patch at ${home.toFixed(2)} s`);
    expect(inFire).toBe(0);
    expect(home).toBeGreaterThan(0);
  });
  it('(b) a boss re-engaging mid-walk lifts the walk home at once', () => {
    const w = setup([spawn(301, at(-4, 0, 6), Math.PI)], at(4, 0, -14), flatLevel(), 0);
    const boss = new StubBoss(900, at(0, 0, 14));
    boss.engaged = false;
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies[0] as unknown as G;
    Object.assign(h.pos, { x: -4, y: 0.001, z: 1 });
    h.standDown(w.ctx(), { restore: true });
    w.run(0.3);
    expect((h as unknown as { homeAfterReset: boolean }).homeAfterReset).toBe(true);
    boss.engaged = true;
    w.step();
    expect((h as unknown as { homeAfterReset: boolean }).homeAfterReset).toBe(false);
  });
});
