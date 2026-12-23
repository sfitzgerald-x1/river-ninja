// A RED ANSWERS A PLAYER HE CANNOT REACH (EnemySpawn.answersUnreachable; only a spawn that carries it has an `Answer`).
// Such a red used to hold the sword role, run to the foot of the wall and be killed there by shurikens. Now, hurt or thrown
// at by a player he has no way to, he gives the sword role back and throws; else he goes where that player's line does not
// reach; and what he can neither answer nor escape stops hurting him after ANSWER.health. The rules are the lead's.
//
// WHO SAYS THAT THERE IS NO WAY: nav.ts knows climbs and jumps between surfaces but takes all terrain for ONE surface, however
// steep; the bandits' GroundPlanner knows slopes but no climb. So: another surface and nav has a route = reachable; otherwise
// the way on foot decides (shared/wayOnFoot.ts; and before a "none" is believed, one look along the straight line). It is asked
// as soon as he sees the player on a new spot, not first at the hit.
//
// WHAT HE KNOWS: the player where he perceives him, where a mate sees him this moment, and where a blow or a near miss came
// from: at that moment the thrower's real place is taken (the estimate in blowOrigin is too coarse to hide from).
import type { Actor, HitInfo, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { dist3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { isThrownHit } from '../shared/damage';
import { isPlayerActor } from '../shared/player';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, NINJA } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import type { Impact } from './ears';
import { GROUND, navFor, routeTicket, surfaceAt } from './nav';
import type { Squad } from './squad';
import { canWalk, groundTopY, hazardAt, STEER, type SteerResult, surfaceTravel } from './steer';
import { slashReach, TACTICS } from './tactics';

/** Frozen, but for the two switches in `on`: a measurement turns one half of the behaviour off (both true in the game). */
export const ANSWER = Object.freeze({
  on: { throwBack: true, cover: true } as { throwBack: boolean; cover: boolean },
  health: 24, // lost since his last answer; what follows is turned
  forget: 10, // s without knowing of the player: he comes out
  missNear: 2, // m from his body: a projectile that lands here was thrown at him …
  missPast: 1, // … and so was one whose line passes his chest this near
  sameSpot: 3, // m the player may move before the question is a new one
  fallen: 1, // m below the spot asked about: he has jumped down, whatever the distance
  debt: 5, // s a blow waits for the verdict that there is no way to him
  face: 0.35, // s he may take to turn to a player he could throw at, before he runs for cover
  openMax: 3, // s he stays in cover on a place nobody has asked about
  calm: 3, // s without a shot before "no headway" starts to lapse for one in cover
  radius: 12, // m: the farthest cover
  run: 7.5, // m he runs in about a second
  spacing: 1.5, // m between the places looked at
  apart: 1.2, // m between two reds in cover
  lines: 24, // lines of sight a step may spend on the search (a walk to a place is counted as 6)
  look: 0.2, // s between two looks whether his cover still covers
  again: 1.5, // s before a search that found nothing is repeated
  stuck: 0.8, // s without getting nearer to a place: another
});

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const CHEST = H * 0.6; // chestOf, standing
const HEAD = H - 0.1;

/** The places looked at, nearest first, each ring from straight away from the player round to both sides (angle 0 = away). */
const PLACES: readonly { r: number; a: number }[] = (() => {
  const out = [{ r: 0, a: 0 }];
  for (let r: number = ANSWER.spacing; r <= ANSWER.radius + 1e-9; r += ANSWER.spacing) {
    const n = Math.ceil((2 * Math.PI * r) / ANSWER.spacing);
    for (let k = 0; k < n; k++) out.push({ r, a: ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2 * Math.PI) / n });
  }
  return out;
})();

/** The ground planner in the words of the shared question; one for each red, since two askers would drop each other's searches. */
const footPlanner = (phys: PhysicsWorld): WayPlanner => {
  const g = new GroundPlanner(phys, R, H, GRID.maxRise);
  return {
    path: (from, to, now) => {
      const r = g.path(from, to, 1, now);
      return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : r ?? 'none';
    },
  };
};
/** Who hides where, in one simulation. */
const taken = new WeakMap<PhysicsWorld, Map<Answer, Vec3>>();

type Way = 'yes' | 'no' | 'unsure';
interface Him {
  pos: Vec3;
  /** On his feet: only then is his place a spot to ask about. */
  grounded: boolean;
  chest: Vec3; // where his throws start
  eye: Vec3;
  time: number;
}
interface Question {
  at: Vec3;
  me: Vec3;
  surf: number;
  dyn: number;
  /** nav has no route (or no opinion): the way on foot is being searched. */
  foot: boolean;
  /** its own, so that a question given up takes the one held for the planner with it */
  asker: WayAsker;
  steps: number;
}

/** What the red lends it: his senses, his hands and his legs. */
export interface AnswerHost {
  readonly self: Actor;
  readonly box: Box3 | null;
  squad(): Squad;
  /** He sees or hears the player this step. */
  felt(): boolean;
  sees(): boolean;
  /** A mate sees the player at this moment. */
  told(now: number): boolean;
  grounded(): boolean;
  surface(ctx: SimContext): number;
  /** His pursuit has a route to that surface in hand. */
  routed(surf: number): boolean;
  /** Everything but range, line and token: footing, the throw reloaded, his post's rules. */
  mayThrow(ctx: SimContext, p: Actor): boolean;
  throwAt(ctx: SimContext, p: Actor): void;
  /** `unreachable`, the guard of old: no headway for 2 s. */
  stuck(): boolean;
  hold(): void; // sets it, its clock at 0: he keeps off and throws, as today
  unstick(): void;
  retry(ctx: SimContext): void; // runs its clock
  /** The melee token, the ring slot and the pursuit are given back; he stands on his own ground. */
  quit(): void;
  go(ctx: SimContext, to: Vec3): SteerResult;
  face(yaw: number): void;
}

export class Answer {
  private him: Him | null = null;
  private fresh = false;
  /** The highest he stood of late: a player who hops looks over things. */
  private high = { y: -Infinity, time: -Infinity };
  private verdict: { at: Vec3; surf: number; dyn: number; way: Way } | null = null;
  private ask: Question | null = null;
  private planner: WayPlanner | null = null;
  private waitsAt = -Infinity;

  private owed = false;
  private owedSince = 0;
  private shotAt = -Infinity;
  private lost = 0;
  private active = false;
  private openFor = 0;
  /** `unreachable` was set from here. */
  private forced = false;

  private spot: Vec3 | null = null;
  private bad: Vec3[] = [];
  private lookAt = 0;
  private best = Infinity;
  private bestAt = 0;
  private search: { k: number; from: Vec3; spare: Vec3 | null } | null = null;
  private none: { until: number; from: Vec3 } | null = null;
  private work = 0;
  private claimed: Map<Answer, Vec3> | null = null;
  /** For the tests: the steps the last answer took, and the hits turned. */
  steps = 0;
  turned = 0;

  constructor(private readonly host: AnswerHost) {}

  // ---------------------------------------------------------------- what reaches him
  /** A hit, before it does anything. True: it is turned. */
  turns(ctx: SimContext, hit: HitInfo): boolean {
    const p = ctx.player;
    if (!p || hit.attackerId !== p.id) return false;
    // (burning ground tells him nothing about where the player is now)
    if (hit.kind !== 'fire' || isThrownHit(hit)) this.mark(ctx, p);
    this.owe(ctx);
    if (this.lost < ANSWER.health || this.reach(ctx) !== 'no') return false;
    this.turned++;
    return true;
  }
  /** Health the player took from him. */
  took(damage: number): void {
    this.lost += damage;
  }
  /** A projectile of the player's met something solid: was it meant for him? */
  heard(ctx: SimContext, im: Impact): void {
    const p = ctx.player;
    if (!p || im.ownerId !== p.id) return;
    const me = this.host.self.pos, y = Math.min(Math.max(im.pos.y, me.y), me.y + H);
    if (Math.hypot(distXZ(im.pos, me), im.pos.y - y) > ANSWER.missNear && !(im.from && passes(im.from, im.pos, chestOf(this.host.self)))) return;
    this.mark(ctx, p);
    this.owe(ctx);
  }
  /** He waits below for a climb token: no headway, but no wall either. */
  waits(now: number): void {
    this.waitsAt = now;
  }
  /** A throw left his hand, or a cut began. */
  answered(): void {
    this.owed = false;
    this.lost = 0;
  }
  private owe(ctx: SimContext): void {
    if (!this.owed) this.owedSince = ctx.time;
    this.owed = true;
    this.shotAt = ctx.time;
  }
  private mark(ctx: SimContext, p: Actor): void {
    const b = p.bounds();
    const chest = isPlayerActor(p) ? p.motor.center() : chestOf(p);
    if (this.him && distXZ(this.him.pos, p.pos) > ANSWER.sameSpot) this.high.y = -Infinity;
    if (p.pos.y >= this.high.y || ctx.time - this.high.time > 2) this.high = { y: p.pos.y, time: ctx.time };
    this.him = { pos: { ...p.pos }, grounded: isPlayerActor(p) ? p.motor.grounded : true, chest: { ...chest }, eye: { x: p.pos.x, y: b.max.y - 0.1, z: p.pos.z }, time: ctx.time };
    this.fresh = true;
  }

  // ---------------------------------------------------------------- can he be reached?
  /** 'open': nobody has asked about where he stands now, or the search is still running. */
  private reach(ctx: SimContext): Way | 'open' {
    const h = this.him;
    if (!h) return 'open';
    const self = this.host.self;
    // (within a cut's reach: whatever the planners say)
    if (Math.abs(h.pos.y - self.pos.y) <= 1 && distXZ(h.pos, self.pos) <= slashReach() && ctx.physics.lineOfSight(chestOf(self), h.chest)) return 'yes';
    const v = this.verdict && this.holds(ctx, h) ? this.verdict.way : null;
    if (v === 'no') return 'no';
    // (no headway: but not when that was only said from here, nor while he waits his turn at a climb)
    if (this.host.stuck() && !this.forced && ctx.time - this.waitsAt > 0.5) return 'no';
    return v ?? 'open';
  }
  /** Is the verdict about the spot he is on now? A jump on it is still on it; a jump down from it is not. */
  private holds(ctx: SimContext, h: Him): boolean {
    const v = this.verdict!;
    if (v.dyn !== ctx.physics.dynamicVersion() || h.pos.y < v.at.y - ANSWER.fallen) return false;
    if (this.host.grounded() && this.host.surface(ctx) !== v.surf) return false;
    return (h.grounded ? dist3(h.pos, v.at) : distXZ(h.pos, v.at)) <= ANSWER.sameSpot;
  }
  /** Every step while alert or searching, after he has acted: his own pursuit has the step's route query first. */
  think(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p) return this.forget();
    if (this.host.felt() || this.host.told(ctx.time)) this.mark(ctx, p);
    const h = this.him;
    if (h && !this.ask && (this.fresh || this.active) && h.grounded && this.host.grounded() && !(this.verdict && this.holds(ctx, h)))
      this.ask = { at: { ...h.pos }, me: { ...this.host.self.pos }, surf: this.host.surface(ctx), dyn: ctx.physics.dynamicVersion(), foot: false, asker: newWayAsker(), steps: 0 };
    this.fresh = false;
    if (this.ask) this.inquire(ctx, this.ask);
    if (this.reach(ctx) === 'yes') {
      this.owed = false;
      this.lost = 0;
      if (this.active) this.leave();
    }
  }
  private inquire(ctx: SimContext, q: Question): void {
    const phys = ctx.physics;
    let way: Way | null = null;
    q.steps++;
    if (!q.foot) {
      const theirs = surfaceAt(phys, q.at);
      if (theirs === q.surf) {
        // (one roof: the foot planner knows no floor more than GRID.deckAbove over the terrain and would say "none")
        if (theirs !== GROUND) way = 'yes';
        else q.foot = true;
      } else if (this.host.routed(theirs)) way = 'yes';
      else if (!routeTicket(phys, ctx.time)) return;
      else if (navFor(phys).route(q.me, q.surf, q.at, theirs)) way = 'yes';
      else q.foot = true;
    }
    if (!way) {
      // (from the player down to him: a perch has little ground round it, so a "no" comes quickly)
      const w = wayOnFoot(q.asker, (this.planner ??= footPlanner(phys)), q.at, q.me, ctx.time, GRID.maxRise + 0.1);
      if (w === 'unknown') return;
      way = w === 'none' ? 'no' : w === 'unproven' ? 'unsure' : 'yes';
      // (a stair steeper than its cells allow, 0.9 m over 1.5 m, is none to it, and to nav one that starts with a low step from
      // the terrain: the bounded look along the straight line judges every single step. Off that line both stay blind.)
      if (way === 'no' && canWalk(phys, q.me, q.at)) way = 'yes';
    }
    this.verdict = { at: q.at, surf: q.surf, dyn: q.dyn, way };
    this.steps = q.steps;
    this.ask = null;
    if (way === 'yes') this.unforce(); // (he kept off because there was no way: now there is one)
  }

  // ---------------------------------------------------------------- what he does
  /** Alert or searching, with nothing else in hand. True: this step is decided; false: what he does today. */
  act(ctx: SimContext): boolean {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const h = this.him;
    if (!p || !h) return false;
    const now = ctx.time, host = this.host, r = this.reach(ctx);
    if (!this.active) {
      if (this.owed && now - this.shotAt > ANSWER.debt) this.owed = false;
      if (!this.owed || r !== 'no') return false;
      this.active = true;
      this.openFor = 0;
    }
    this.openFor = r === 'open' && !this.ask ? this.openFor + ctx.dt : 0;
    if (r === 'yes' || r === 'unsure' || this.openFor > ANSWER.openMax || now - h.time > ANSWER.forget) {
      this.leave();
      return false;
    }
    // the answer comes first (where there is no cover he throws whenever he can, owed or not)
    const squad = host.squad(), id = host.self.id;
    if (ANSWER.on.throwBack && (this.owed || this.none) && host.mayThrow(ctx, p) && distXZ(host.self.pos, h.pos) <= NINJA.throwRangeMax && ctx.physics.lineOfSight(chestOf(host.self), h.chest)) {
      if (host.sees()) {
        if (squad.requestThrow(id)) {
          host.quit();
          host.throwAt(ctx, p);
          return true;
        }
      } else if (now - this.owedSince < ANSWER.face) {
        host.quit();
        host.face(yawToward(host.self.pos, h.pos));
        return true;
      }
    }
    if (ANSWER.on.cover && this.hide(ctx, h)) {
      host.quit();
      squad.releaseThrow(id);
      if (host.stuck() && now - this.shotAt > ANSWER.calm) host.retry(ctx);
      return true;
    }
    // nowhere to hide: he keeps his distance and throws, as one that made no headway does today
    if (!host.stuck() || this.forced) {
      host.hold();
      this.forced = true;
    }
    return false;
  }

  /** To a place out of his line, and there he stays. False: there is none. */
  private hide(ctx: SimContext, h: Him): boolean {
    const host = this.host, me = host.self.pos, now = ctx.time;
    if (this.spot && now >= this.lookAt) {
      this.lookAt = now + ANSWER.look;
      if (!this.hidden(ctx, distXZ(me, this.spot) <= 0.4 ? me : this.spot, h)) this.drop(false);
    }
    if (!this.spot) {
      if (this.none && now < this.none.until && dist3(this.none.from, h.pos) < ANSWER.spacing) return false;
      const s = this.look(ctx, h);
      if (s === null) {
        this.none = { until: now + ANSWER.again, from: { ...h.pos } };
        this.bad.length = 0;
        return false;
      }
      host.face(yawToward(me, h.pos));
      if (s === 'looking') return !this.none; // (he stands for these few steps; one who found nothing before goes on as he was)
      this.none = null;
      this.spot = s;
      (this.claimed = claims(ctx.physics)).set(this, s);
      this.lookAt = now + ANSWER.look;
      this.best = Infinity;
      this.bestAt = now;
    }
    const d = distXZ(me, this.spot);
    if (d <= 0.4) {
      host.face(yawToward(me, h.pos));
      return true;
    }
    if (d < this.best - 0.2) {
      this.best = d;
      this.bestAt = now;
    }
    if (host.go(ctx, this.spot) === 'blocked' || now - this.bestAt > ANSWER.stuck) this.drop(true);
    return true;
  }
  private drop(bad: boolean): void {
    if (bad && this.spot) this.bad.push(this.spot);
    this.spot = null;
    this.search = null;
    this.claimed?.delete(this);
  }
  /** The search for a place, ANSWER.lines a step. The nearest within a second's run that covers with a margin; else the nearest
   *  that covers at all. null: there is none. */
  private look(ctx: SimContext, h: Him): Vec3 | 'looking' | null {
    if (!this.search) this.search = { k: 0, from: { ...this.host.self.pos }, spare: null };
    const s = this.search;
    const away = distXZ(h.pos, s.from) > 0.01 ? yawToward(h.pos, s.from) : 0;
    this.work = 0;
    for (; s.k < PLACES.length; s.k++) {
      if (this.work >= ANSWER.lines) return 'looking';
      const c = PLACES[s.k];
      if (s.spare && c.r > ANSWER.run) break;
      const g = this.place(ctx, s.from, away + c.a, c.r);
      if (!g || !this.hidden(ctx, g, h) || !this.walks(ctx, g)) continue;
      if (this.margin(ctx, g, h)) {
        this.search = null;
        return g;
      }
      s.spare ??= g;
    }
    this.search = null;
    return s.spare;
  }
  /** Footing for his body, on his own ground, that nobody else has taken. */
  private place(ctx: SimContext, from: Vec3, yaw: number, r: number): Vec3 | null {
    const phys = ctx.physics, x = from.x + Math.sin(yaw) * r, z = from.z + Math.cos(yaw) * r, box = this.host.box;
    if (box && (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z)) return null;
    const g = r > 0 ? { x, y: groundTopY(phys, x, z, from.y + 3), z } : { ...from };
    if (Math.abs(g.y - from.y) > 4 || this.bad.some((b) => distXZ(b, g) < 1)) return null;
    for (const [a, s] of claims(phys)) if (a !== this && distXZ(s, g) < ANSWER.apart) return null;
    if (hazardAt(phys, g, STEER.hazardMargin)) return null;
    return phys.isFree(bodyBox({ pos: { x, y: g.y + MOVE.stepHeight + 0.05, z }, radius: R, height: H - MOVE.stepHeight - 0.05 })) ? g : null;
  }
  /** Can he simply run there: no edge or hazard on the straight line, no wall he cannot round, nobody standing on it? */
  private walks(ctx: SimContext, g: Vec3): boolean {
    const me = this.host.self.pos, d = distXZ(me, g);
    if (d < 0.05) return true;
    this.work += 6;
    if (surfaceTravel(ctx.physics, me, { x: (g.x - me.x) / d, y: 0, z: (g.z - me.z) / d }, d, TACTICS.defensiveMaxDrop, false) < d - 0.25) return false;
    if (!canWalk(ctx.physics, me, g)) return false;
    return !ctx.actors.some((a) => a !== this.host.self && a.alive() && distXZ(a.pos, g) < 2 * R + 0.1 && Math.abs(a.pos.y - g.y) < H);
  }
  /** Out of his line, chest and head: from his eye, from where his throws start, and from as high as he has just hopped. */
  private hidden(ctx: SimContext, g: Vec3, h: Him): boolean {
    const head = { x: g.x, y: g.y + HEAD, z: g.z }, chest = { x: g.x, y: g.y + CHEST, z: g.z };
    const lift = ctx.time - this.high.time <= 2 ? this.high.y - h.pos.y : 0;
    for (const e of lift > 0.5 ? [{ x: h.eye.x, y: h.eye.y + lift, z: h.eye.z }, h.eye, h.chest] : [h.eye, h.chest]) for (const t of [head, chest]) {
      this.work++;
      if (ctx.physics.lineOfSight(e, t)) return false;
    }
    return true;
  }
  /** … and also if he takes a step to either side, or leans out toward it? */
  private margin(ctx: SimContext, g: Vec3, h: Him): boolean {
    const l = distXZ(h.pos, g) || 1, ux = (g.x - h.pos.x) / l, uz = (g.z - h.pos.z) / l;
    for (const [dx, dz] of [[ux, uz], [-uz, ux], [uz, -ux]]) for (const y of [HEAD, CHEST]) {
      this.work++;
      if (ctx.physics.lineOfSight({ x: h.eye.x + dx, y: h.eye.y, z: h.eye.z + dz }, { x: g.x, y: g.y + y, z: g.z })) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- the ways out
  /** It is over for now: he does what he does today. What he has lost since his last answer stays counted. */
  private leave(): void {
    this.active = this.owed = false;
    this.openFor = 0;
    this.none = null;
    this.bad.length = 0;
    this.drop(false);
    this.unforce();
  }
  private unforce(): void {
    if (this.forced) this.host.unstick();
    this.forced = false;
  }
  /** Death, a stand-down, unaware again, retired: nothing of it is left. */
  forget(): void {
    this.leave();
    this.him = this.verdict = this.ask = null;
    this.fresh = false;
    this.lost = 0;
    this.shotAt = this.waitsAt = this.high.y = this.high.time = -Infinity;
  }
  /** For the tests and the measurement. */
  state(): { active: boolean; way: Way | null; asking: boolean; lost: number; spot: Vec3 | null } {
    return { active: this.active, way: this.verdict?.way ?? null, asking: this.ask !== null, lost: this.lost, spot: this.spot };
  }
}

const claims = (phys: PhysicsWorld): Map<Answer, Vec3> => {
  let m = taken.get(phys);
  if (!m) taken.set(phys, (m = new Map()));
  return m;
};
/** Does the line a → b pass within ANSWER.missPast of `c`? */
function passes(a: Vec3, b: Vec3, c: Vec3): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y, a.z + dz * t - c.z) <= ANSWER.missPast;
}
