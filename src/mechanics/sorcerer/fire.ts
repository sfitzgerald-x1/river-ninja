// THE SORCERER's FIREBALLS and the flames they leave. A ball leaves his palm, sinks slowly and turns a little after the player as it comes; nothing on
// the ground tells where it will land, for THE BALL IN FLIGHT IS THE WARNING. What makes that fair is all here:
//  - it turns by at most SORCERER.fan.turn, and no more at all once it has been within `straight` m of him: the last of its way is a line he can step off;
//  - it never rises: its fall is fixed as it is thrown, to come to his chest where he then stands;
//  - it harms nobody before it has been CLOSE.flight s in the air, however fast he runs into it (he is never thrown at from nearer than fan.near either);
//  - a three costs one heart, a cast two, SORCERER.hurts.apart s from one to the next (the cast's flames on the ground counted in);
//  - what it leaves on the ground: `lightPatch`, below.
// THE RAIN (his storm) flies by a clock of its own (`Rain`): 24 balls climb, each to straight over its own spot of ground; they stop, all in the same
// step, and hang there: the lights in the sky are the warning and the map. Then they fall straight down, eight at a time. Once they hang, no spot moves.
// Whatever solid one of them meets on its way, up or down, it goes out there and leaves no flames.
// While they hang and fall, `marks` tells where each comes down (CharacterView.rainMarks); one that a roof or a tree will stop has no mark.
// (Every number: SORCERER.fan, .storm, .hurts and .patch in spells.ts. That file and this one import each other: nothing here reads it before it is called)
import type { Actor, GameEvents, ProjectileLike, RainMarkView, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, distXZ, wrapAngle, yawOf, type Rng } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { throwShuriken, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { isPhased } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { FIRE, MOVE } from '../shared/tuning';
import { CLOSE, patchAllowed, SORCERER, terrainUnder } from './spells';

/** Sim times are sums of steps: two that are this near (s) are the same step. */
const SAME = 1e-6;
/** A surface whose normal rises at least so far is a floor, not a wall. */
const FLOOR = 0.5;

/** One cast, the nine or the rain: what it has cost the player so far, by its balls and by the flames they left. */
export interface Storm {
  hearts: number;
  last: number;
}
/** Three balls thrown one after the other. */
export interface Volley {
  /** one of them has hit: the others do no harm */
  spent: boolean;
  storm: Storm | null;
}
export const newStorm = (): Storm => ({ hearts: 0, last: -Infinity });
export const newVolley = (storm: Storm | null): Volley => ({ spent: false, storm });
/** May this cast cost him another heart now? */
const mayHurt = (s: Storm | null, now: number): boolean => !s || (s.hearts < SORCERER.hurts.hearts && now - s.last >= SORCERER.hurts.apart - SAME);

/** Where a light may come down at x / z (its ground there), or null. `near`: also off the sorcerer's own ground, as those round the player's feet may. */
export type RainGround = (ctx: SimContext, x: number, z: number, near: boolean) => Vec3 | null;
/** One light of a rain, and the spot under it. */
interface Light {
  /** m from the player to its spot; all of them go along with him until they hang */
  dx: number;
  dz: number;
  /** its spot, on the ground */
  at: Vec3;
  /** which eight it falls with: 0, 1, 2 */
  eight: number;
}
export interface Rain {
  readonly storm: Storm;
  /** the nearest to the player first: [0] is the one over his head */
  readonly lights: Light[];
  /** balls that have still to leave the sorcerer */
  left: number;
  /** s since the first of them left, to the end of this step; and when they stop climbing */
  clock: number;
  top: number;
  /** they hang, or fall: every spot is fixed */
  set: boolean;
  middle: Vec3;
  readonly ground: RainGround;
  readonly rng: Rng;
}
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** A spot between `least` and `most` m from the player, clear of every other light but `but`; null: none was found. */
function findSpot(ctx: SimContext, r: Rain, least: number, most: number, but: Light | null = null): Omit<Light, 'eight'> | null {
  for (let n = 0; n < SORCERER.storm.tries; n++) {
    const a = r.rng.next() * 2 * Math.PI;
    const d = Math.sqrt(r.rng.range(least * least, most * most)); // (even over the ground, not over the distance)
    const spot = spotAt(ctx, r, Math.sin(a) * d, Math.cos(a) * d, but);
    if (spot) return spot;
  }
  return null;
}
function spotAt(ctx: SimContext, r: Rain, dx: number, dz: number, but: Light | null = null): Omit<Light, 'eight'> | null {
  const q = { x: r.middle.x + dx, z: r.middle.z + dz };
  if (r.lights.some((l) => l !== but && gap(l.at, q) < SORCERER.storm.apart)) return null;
  const at = r.ground(ctx, q.x, q.z, Math.hypot(dx, dz) <= SORCERER.storm.near.within);
  return at && { dx, dz, at };
}
/** The ground under the player's feet, a floor too: over it hangs the light in the middle. */
const footing = (ctx: SimContext, p: Vec3): Vec3 => ({ x: p.x, y: ctx.physics.groundHeight(p.x, p.z, p.y + 0.3).y, z: p.z });
/** THE MAP OF A RAIN round a player at `P`: one light over him, `near.many` round him, the others over the rest of the ground. (On cramped ground there are
 *  fewer: never two nearer to each other than storm.apart) */
export function layRain(ctx: SimContext, P: Vec3, ground: RainGround, rng: Rng): Rain {
  const S = SORCERER.storm;
  const r: Rain = { storm: newStorm(), lights: [], left: 0, clock: ctx.dt, top: S.climb, set: false, middle: { ...P }, ground, rng };
  const add = (l: Omit<Light, 'eight'> | null) => void (l && r.lights.push({ ...l, eight: 0 }));
  add({ dx: 0, dz: 0, at: footing(ctx, P) });
  // (those near him one to each part of the circle, so that they always find room: thrown at random, the seventh sometimes had none)
  const part = (2 * Math.PI) / S.near.many;
  const turned = rng.next() * part;
  for (let i = 0; i < S.near.many; i++) {
    const a = turned + i * part + rng.range(-S.near.sway, S.near.sway);
    const d = rng.range(S.near.from, S.near.within - 0.1);
    add(spotAt(ctx, r, Math.sin(a) * d, Math.cos(a) * d) ?? findSpot(ctx, r, S.apart, S.near.within));
  }
  while (r.lights.length < S.balls) {
    const spot = findSpot(ctx, r, S.near.within, S.within);
    if (!spot) break;
    add(spot);
  }
  r.lights.sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
  r.lights.forEach((l, i) => (l.eight = i % S.eights)); // (near and far ones in each)
  r.left = r.lights.length;
  return r;
}
/** Until they hang the lights go along with the player. One whose spot is no ground of his any more takes another. In the last storm.settle s none does, or it
 *  would have to leap across the sky: it may go along past the edge of his own ground, and where no light may come down it stays over the last good spot. */
function follow(ctx: SimContext, r: Rain): void {
  const S = SORCERER.storm;
  const p = ctx.player?.alive() && !isPhased(ctx.player) ? ctx.player : null; // (they cannot follow whom nobody sees)
  if (p) r.middle = { ...p.pos };
  for (const [i, l] of r.lights.entries()) {
    if (i === 0) {
      if (p) l.at = footing(ctx, p.pos);
      continue;
    }
    const near = Math.hypot(l.dx, l.dz) <= S.near.within;
    const settles = r.top - r.clock <= S.settle;
    const at = r.ground(ctx, r.middle.x + l.dx, r.middle.z + l.dz, near || settles);
    if (at) l.at = at;
    else if (!settles) {
      const other = near ? findSpot(ctx, r, S.apart, S.near.within, l) : findSpot(ctx, r, S.near.within, S.within, l);
      if (other) Object.assign(l, other);
    }
  }
}
/** The velocity of a ball of this rain at `pos`, in the step that begins at `t` on its clock. */
function rainVel(r: Rain, l: Light, pos: Vec3, t: number, dt: number): Vec3 {
  const S = SORCERER.storm;
  if (t < r.top - SAME) {
    const left = Math.max(r.top - t, dt, SAME);
    return { x: (l.at.x - pos.x) / left, y: (l.at.y + S.height - pos.y) / left, z: (l.at.z - pos.z) / left };
  }
  return { x: 0, y: t < r.top + S.hang + l.eight * S.every - SAME ? 0 : -S.fall, z: 0 };
}

/** What is walked on, however high it stands over the ground; and what stops the rain, however low. (By tag: a deck and a roof are the same box) */
const WALKED = /bridge|deck|step|stair|terrace|porch|platform/;
const COVER = /roof|eave|thatch|tile|tent|house|hall|pagoda|pavilion|tower|barn|shed|stable|lintel|beam|coping|trunk|tree|cedar|cane|cherry|sakura|maple|bush|shrub/;
/** Does `s`, met by a light at x / z, shelter what is under it, rather than being ground itself? Untagged, it does if a player has room to stand under it;
 *  but not when it is no higher than the floor he stands on (`floor`: the height of his feet). */
function shelters(physics: PhysicsWorld, s: Solid, x: number, z: number, floor: number): boolean {
  if (s.slideTop) return true;
  const tag = s.tag ?? '';
  if (WALKED.test(tag)) return false;
  if (COVER.test(tag)) return true;
  return s.box.max.y > floor + MOVE.stepHeight && s.box.min.y - physics.groundHeight(x, z, s.box.min.y).y >= BODY_SIZE.player.height;
}
/** WHERE A LIGHT THAT HANGS AT `from` COMES DOWN: the ray it flies along, all of it at once; null: a roof or a tree stops it, or water puts it out. */
function comesDown(physics: PhysicsWorld, from: Vec3, floor: number): Vec3 | null {
  const h = physics.raycast(from, { x: from.x, y: physics.terrainHeight(from.x, from.z) - 1, z: from.z });
  if (!h || (h.solid && shelters(physics, h.solid, from.x, from.z, floor))) return null;
  const w = physics.waterAt(from.x, from.z);
  return w && w.depth > FIRE.waterDepth && h.point.y <= w.surfaceY ? null : h.point;
}

/** (`vel`: the thrown thing's own velocity, which it flies by: combat/shuriken.ts) */
export type Ball = ProjectileLike & { cut?(): void; isStuck?(): boolean; readonly vel?: Vec3 };
interface Flying {
  ball: Ball;
  volley: Volley;
  /** it has been near him, and turns no more */
  straight: boolean;
  /** it is a ball of a rain, and this is its light */
  rain?: { of: Rain; light: Light };
  /** its mark on the ground, once it hangs (null: it has none), and the solids it was worked out from (PhysicsWorld.dynamicVersion) */
  mark?: RainMarkView | null;
  markOf?: number;
}

export class Fireballs {
  private readonly flying = new Map<number, Flying>();
  private rains: Rain[] = [];
  /** what `marks` returns: always this one array, filled anew */
  private readonly marksBuf: RainMarkView[] = [];
  /** the time of his last step (a ball asks while it flies, without a context of its own) */
  private now = 0;
  /** Built floor height when caster is posted on a deck; null on terrain. */
  deckY: number | null = null;

  constructor(
    private readonly ownerId: number,
    /** a ball of this cast has met the floor at this place */
    private readonly landed: (ctx: SimContext, at: Vec3, storm: Storm | null) => void,
  ) {}

  inAir(): boolean {
    for (const { ball } of this.flying.values()) if (ball.alive() && !ball.isStuck?.()) return true;
    return false;
  }
  /** True while at least one live ball can still hit P (raining, near P, or still moving toward P) — Lead 82d987bf #1. */
  canStillHit(P: Vec3 | null): boolean {
    if (!P) return this.inAir();
    for (const { ball, volley } of this.flying.values()) {
      if (!ball.alive() || ball.isStuck?.()) continue;
      if (volley.storm !== null) return true;
      const bp = ball.view().pos;
      const dx = P.x - bp.x, dz = P.z - bp.z;
      if (dx * dx + dz * dz <= (SORCERER.patch.radius + 1.2) ** 2) return true;
      const v = ball.vel;
      if (!v || v.x * dx + v.z * dz > 0) return true;
    }
    return false;
  }

  /** One ball from `from` at a player whose feet are at `at`. */
  throwAt(ctx: SimContext, deps: EnemyDeps, from: Vec3, at: Vec3, volley: Volley): Ball {
    const F = SORCERER.fan;
    const yaw = yawToward(from, at);
    const t = Math.max(distXZ(from, at) / F.speed, SAME);
    const sink = clamp((at.y + F.chest - from.y) / t, -F.sink.most, -F.sink.least);
    const thrown = ctx.time;
    this.now = ctx.time;
    const ball = throwShuriken(ctx, deps.shuriken, {
      kind: 'fireBolt',
      ownerId: this.ownerId,
      faction: 'enemy',
      pos: { ...from },
      vel: { x: Math.sin(yaw) * F.speed, y: sink, z: Math.cos(yaw) * F.speed },
      damage: F.damage,
      hitKind: 'enemyFire',
      radius: F.radius,
      gravity: 0, // (it sinks at the pace it was thrown with, and so never rises)
      flatTime: 0,
      life: F.life,
      harms: () => !volley.spent && this.now - thrown >= CLOSE.flight - SAME && mayHurt(volley.storm, this.now),
    }) as Ball;
    this.flying.set(ball.id, { ball, volley, straight: false });
    return ball;
  }

  /** The next ball of `rain` leaves him, from `from`: the farthest first, they have the longest way. */
  throwRain(ctx: SimContext, deps: EnemyDeps, from: Vec3, rain: Rain): Ball {
    const S = SORCERER.storm;
    if (!this.rains.includes(rain)) this.rains.push(rain);
    this.now = ctx.time;
    const light = rain.lights[--rain.left];
    const ball = throwShuriken(ctx, deps.shuriken, {
      kind: 'fireBolt',
      ownerId: this.ownerId,
      faction: 'enemy',
      pos: { ...from },
      vel: rainVel(rain, light, from, rain.clock - ctx.dt, ctx.dt),
      damage: SORCERER.fan.damage,
      hitKind: 'enemyFire',
      radius: SORCERER.fan.radius,
      gravity: 0,
      flatTime: 0,
      life: S.life,
      harms: () => rain.set && rain.clock - rain.top >= S.soonest - SAME && mayHurt(rain.storm, this.now),
    }) as Ball;
    this.flying.set(ball.id, { ball, volley: newVolley(rain.storm), straight: true, rain: { of: rain, light } });
    return ball;
  }
  /** One step of a rain's clock: its lights go along with the player, or they stop. */
  private advance(ctx: SimContext, r: Rain): void {
    const S = SORCERER.storm;
    if (!r.set) {
      // (held up, by a warp, they stop later: the last one too needs its time to climb)
      if (r.left > 0) r.top = Math.max(r.top, r.clock + r.left * rainEvery() + S.rises);
      follow(ctx, r);
      if (r.top - r.clock <= ctx.dt + SAME) {
        r.set = true;
        r.top = r.clock + ctx.dt;
        // (one that stayed behind may have come too near to another: it goes out, for a lane between any two is promised)
        const kept: Light[] = [];
        for (const l of r.lights) {
          if (kept.every((k) => gap(k.at, l.at) >= S.apart - SAME)) kept.push(l);
          else for (const [id, f] of [...this.flying]) if (f.rain?.light === l) this.flying.delete(id), f.ball.cut?.();
        }
      }
    }
    r.clock += ctx.dt;
  }

  /** Works out where a light that hangs at `pos`, or falls from there, comes down; anew only when a gate or the like has moved meanwhile. */
  private markLight(ctx: SimContext, f: Flying, r: Rain, l: Light, pos: Vec3): void {
    const v = ctx.physics.dynamicVersion();
    if (f.mark !== undefined && f.markOf === v) return;
    f.markOf = v;
    const at = comesDown(ctx.physics, pos, r.lights[0].at.y);
    const S = SORCERER.storm;
    f.mark = at && { x: at.x, y: at.y, z: at.z, radius: SORCERER.patch.radius, left: 0, of: S.hang + l.eight * S.every + (l.at.y + S.height - at.y) / S.fall, ...(this.deckY !== null ? { deckY: this.deckY } : {}) };
  }
  /** THE MARKS OF THE RAIN as things stand now: one for each ball that hangs or falls and will reach the ground. (One array, and the same marks in it) */
  marks(): readonly RainMarkView[] {
    this.marksBuf.length = 0;
    for (const f of this.flying.values()) {
      if (!f.mark || !f.rain || !f.ball.alive()) continue;
      f.mark.left = Math.max(0, f.rain.of.top + f.mark.of - f.rain.of.clock);
      this.marksBuf.push(f.mark);
    }
    return this.marksBuf;
  }

  /** Every step, before they fly: each turns after him (or goes by its rain's clock), and goes out on water. */
  step(ctx: SimContext): void {
    this.now = ctx.time;
    if (this.rains.length) {
      const up = new Set([...this.flying.values()].map((f) => f.rain?.of));
      this.rains = this.rains.filter((r) => up.has(r));
      for (const r of this.rains) this.advance(ctx, r);
    }
    const F = SORCERER.fan;
    const p = ctx.player?.alive() ? ctx.player : null;
    for (const [id, f] of [...this.flying]) {
      const { ball } = f;
      if (!ball.alive()) {
        this.flying.delete(id);
        continue;
      }
      const { pos } = ball.view();
      const w = ctx.physics.waterAt(pos.x, pos.z);
      if (w && w.depth > FIRE.waterDepth && pos.y <= w.surfaceY && pos.y >= w.surfaceY - w.depth) {
        this.flying.delete(id);
        ball.cut?.();
        continue;
      }
      if (f.rain && ball.vel) {
        const { of: r, light } = f.rain;
        const t = r.clock - ctx.dt;
        if (r.set && t >= r.top - SAME) this.markLight(ctx, f, r, light, pos);
        Object.assign(ball.vel, rainVel(r, light, pos, t, ctx.dt));
        continue;
      }
      if (!p || f.straight || !ball.vel) continue;
      if (distXZ(pos, p.pos) <= F.straight) {
        f.straight = true;
        continue;
      }
      if (isPhased(p)) continue; // (it cannot follow whom nobody sees)
      const yaw = yawOf(ball.vel);
      const to = yaw + clamp(wrapAngle(yawToward(pos, p.pos) - yaw), -F.turn * ctx.dt, F.turn * ctx.dt);
      const v = Math.hypot(ball.vel.x, ball.vel.z);
      ball.vel.x = Math.sin(to) * v;
      ball.vel.z = Math.cos(to) * v;
    }
  }

  /** A projectile came to rest: is it one of his, a body it hit spends its volley, and a floor takes fire. */
  impact(ctx: SimContext, e: GameEvents['projectileImpact']): void {
    const f = this.flying.get(e.projectileId);
    if (!f) return;
    this.flying.delete(e.projectileId);
    f.ball.cut?.(); // (a flame does not stay stuck in the ground like an arrow)
    if (e.onEntity) {
      if (e.harmless) return;
      f.volley.spent = true;
      if (f.volley.storm) hurtBy(f.volley.storm, ctx.time);
    } else if (f.rain && !(f.rain.of.set && terrainUnder(ctx.physics, e.pos))) return; // (a roof, a tree, a deck: it goes out there)
    else if (e.normal.y >= FLOOR) this.landed(ctx, e.pos, f.volley.storm);
  }

  /** All of them are taken out of the air. */
  cut(): void {
    for (const { ball } of this.flying.values()) if (ball.alive()) ball.cut?.();
    this.flying.clear();
    this.rains = [];
  }
}
/** s from one ball of a rain to the next, as they leave him. */
export const rainEvery = (): number => SORCERER.storm.leaves / (SORCERER.storm.balls - 1);

/** The cast has cost him a heart. */
export function hurtBy(s: Storm, now: number): void {
  s.hearts++;
  s.last = now;
}

/** The patches of every sorcerer in this world, the oldest first. */
const LIT = new WeakMap<PhysicsWorld, { id: number; owner: number }[]>();
export interface PatchOwner {
  id: number;
  /** may a tick of it be delivered to `victim` now? */
  admit: (ctx: SimContext, victim: Actor) => boolean;
  /** the cast it comes from: its ticks count among that cast's hearts */
  storm: Storm | null;
  /** how many of HIS may burn at once, when that is fewer than SORCERER.patch.most */
  most?: number;
  /** a tick of a cast's patch is about to be delivered */
  asks?: (storm: Storm) => void;
}
/** THE FLAMES ON THE GROUND at `at`, or null: not where fire may not lie (`patchAllowed`), not within SORCERER.patch.apart of flames that burn already, and
 *  never more than SORCERER.patch.most at once, all sorcerers together (nor more than `by.most` of his own): the oldest goes out for a new one. */
export function lightPatch(ctx: SimContext, at: Vec3, by: PatchOwner): number | null {
  const P = SORCERER.patch;
  const g = patchAllowed(ctx, at, true);
  if (!g) return null;
  const field = fireField(ctx.physics);
  const live = field.views().filter((v) => v.faction === 'enemy');
  if (live.some((v) => distXZ(v.pos, g) < P.apart)) return null;
  const lit = (LIT.get(ctx.physics) ?? []).filter((q) => live.some((v) => v.id === q.id));
  const oldestOut = (at: number) => field.quench(ctx, lit.splice(at, 1)[0].id);
  while (lit.length >= P.most) oldestOut(0);
  while (by.most !== undefined && lit.filter((q) => q.owner === by.id).length >= Math.max(1, by.most)) oldestOut(lit.findIndex((q) => q.owner === by.id));
  const onTerrain = Math.abs(g.y - ctx.physics.terrainHeight(g.x, g.z)) < 0.05;
  const id = field.ignite(ctx, {
    ownerId: by.id,
    faction: 'enemy',
    pos: g,
    radius: P.radius,
    duration: P.burn,
    hitKind: 'enemyFire',
    tick: { damage: P.damage, interval: P.every },
    grace: P.grace,
    ...(onTerrain ? { hurtHeight: P.hurtHeight } : { deckY: g.y }), // (low fire is measured from the terrain; on a floor the field's own height holds)
    wallBlocks: true,
    admit: (c, victim) => {
      if (!mayHurt(by.storm, c.time) || !by.admit(c, victim)) return false;
      if (by.storm) by.asks?.(by.storm);
      return true;
    },
  });
  if (id !== null) lit.push({ id, owner: by.id });
  LIT.set(ctx.physics, lit);
  return id;
}
