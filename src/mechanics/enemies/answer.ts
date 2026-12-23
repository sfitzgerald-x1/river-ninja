// A RED ANSWERS A PLAYER HE CANNOT REACH (EnemySpawn.answersUnreachable; only a spawn that carries it has an `Answer`).
// Such a red used to hold the sword role, run to the foot of the wall and be killed there by shurikens. Now, hurt or thrown
// at by a player he has no way to, he gives the sword role back and throws; else he goes where that player's line does not
// reach; and what he can neither answer nor escape stops hurting him after ANSWER.health. The rules are the lead's.
//
// WHO SAYS THAT THERE IS NO WAY: nav.ts knows climbs and jumps between surfaces but takes all terrain for ONE surface, however
// steep; the bandits' GroundPlanner knows slopes but no climb. So: another surface, nav has a route and every stretch of it on
// the ground can be walked = reachable; otherwise the way on foot decides (shared/wayOnFoot.ts; before a "none" is believed, two
// looks along the straight line: one for a walker, one with the jumps and drops of his own steering). It is asked as soon as he
// sees the player on a new spot, not first at the hit; of one he sees only in the air, about the floor under him; one new question
// a step for all reds of a simulation. For a guard with a box, his box comes before all planners (his own guardReaches).
//
// WHAT HE KNOWS: the player where he perceives him, where a mate sees him this moment, and where a blow or a near miss came
// from: at that moment the thrower's real place is taken (the estimate in blowOrigin is too coarse to hide from). Of a player
// in Phase he learns only where the throw set out.
//
// THE COUNT (what he has lost since his last answer) goes with his WOUNDS. Three things clear it and no others: a throw or cut of his
// that is really begun, the player really within his reach, and himself made whole again. Not time, not calm, not the player's death.
import type { Actor, HitInfo, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { dist3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { isThrownHit, type MechanicsHitInfo } from '../shared/damage';
import { jumpArc } from '../shared/kinematics';
import { isPhased } from '../shared/perception';
import { isPlayerActor } from '../shared/player';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, NINJA } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { earsFor, type Impact } from './ears';
import { GROUND, navFor, type NavLink, routeTicket, surfaceAt } from './nav';
import type { Squad } from './squad';
import { canWalk, groundTop, groundTopY, hazardAt, JUMP_CLEARANCE, safeFooting, STEER, type SteerResult, surfaceTravel, WALK_LINE } from './steer';
import { slashReach, TACTICS } from './tactics';

/** Frozen, but for the two switches in `on`: a measurement turns one half of the behaviour off (both true in the game). */
export const ANSWER = Object.freeze({
  on: { throwBack: true, cover: true } as { throwBack: boolean; cover: boolean },
  health: 24, // lost since his last answer; what follows is turned
  forget: 10, // s without knowing of the player: he comes out
  missNear: 2, // m from his body: a projectile that lands here was thrown at him …
  missPast: 1, // … and so was one whose line passes his chest this near
  sameSpot: 3, // m the player may move before the question is a new one
  fallen: 1, // m below the spot asked about: he has jumped down, whatever the distance; m above it: he has climbed, and a "yes" is
  // over; m the red's own height may change
  aloft: 2, // s after he was last seen on his feet: in the air, he is still judged by where he stood
  debt: 5, // s a blow waits for the verdict that there is no way to him
  face: 0.35, // s he may take to turn to a player he could throw at, before he runs for cover
  openMax: 3, // s without a verdict, the player on his feet: he comes out of cover, and an old 'no' protects him no longer
  calm: 3, // s without a shot before "no headway" starts to lapse for one in cover
  radius: 12, // m: the farthest cover
  run: 7.5, // m he runs in about a second
  spacing: 1.5, // m between the places looked at
  apart: 1.2, // m between two reds in cover
  lines: 24, // lines of sight all reds of a simulation together may spend on the search in one step …
  walk: 2, // … each metre of a walk to a place counted as so many
  look: 0.2, // s between two looks whether his cover still covers
  stand: 0.5, // s he stands still for a search; a longer one goes on while he does what he does today
  again: 1.5, // s before a search that found nothing is repeated
  stuck: 0.8, // s without getting nearer to a place: another
});

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const CHEST = H * 0.6; // chestOf, standing
const HEAD = H - 0.1;
const PLAYER_H = BODY_SIZE.player.height;
/** m: as high as the player's jump takes him over the floor he left (a little more: rounding). */
const PLAYER_JUMP = jumpArc(MOVE.jumpSpeed).apex + 0.1;
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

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
/** What all reds of one simulation share in one step (as nav's routeTicket): the search budget and the one new question, and the
 *  reds who want them. */
interface Share {
  t: number;
  spent: number;
  seekers: Set<Answer>;
  asked: boolean;
  askers: Set<Answer>;
}
const shares = new WeakMap<PhysicsWorld, Share>();
const shareOf = (ctx: SimContext): Share => {
  let s = shares.get(ctx.physics);
  if (!s) shares.set(ctx.physics, (s = { t: ctx.time, spent: 0, seekers: new Set(), asked: false, askers: new Set() }));
  if (s.t !== ctx.time) {
    s.t = ctx.time;
    s.spent = 0;
    s.asked = false;
  }
  return s;
};

type Way = 'yes' | 'no' | 'unsure';
interface Him {
  pos: Vec3;
  grounded: boolean;
  /** The spot to ask about: where he stands; in the air the floor under him, if a jump may have taken him up from it. */
  stand: Vec3 | null;
  /** His own place at `time`, not where a throw set out. */
  live: boolean;
  chest: Vec3; // where his throws start
  eye: Vec3;
  time: number;
}
interface Question {
  at: Vec3;
  me: Vec3;
  surf: number;
  dyn: number;
  /** The stretches on foot still to be asked about (null: nav has not been asked yet) … */
  legs: { from: Vec3; to: Vec3 }[] | null;
  /** … the ground under a route of nav's; else the one way on foot from him to the player. */
  route: boolean;
  /** Between two spots on the ground: a jump or a drop on the line is his own steering's business, not nav's. */
  ground: boolean;
  /** One stretch of nav's route could not be judged. */
  unsure: boolean;
  /** its own, so that a question given up takes the one held for the planner with it */
  asker: WayAsker;
  steps: number;
}

/** What the red lends it: his senses, his hands and his legs. */
export interface AnswerHost {
  readonly self: Actor;
  readonly box: Box3 | null;
  squad(): Squad;
  /** GUARD BOX: can he fight a player at `at` without leaving it (guardReaches)? True without a box. */
  reaches(ctx: SimContext, at: Vec3): boolean;
  /** He sees or hears the player this step. */
  felt(): boolean;
  sees(): boolean;
  /** A mate sees the player at this moment. */
  told(now: number): boolean;
  grounded(): boolean;
  surface(ctx: SimContext): number;
  /** The route to that surface his pursuit has in hand. */
  route(surf: number): readonly NavLink[] | null;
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
  /** Where he was last known on his feet: how high, and when. */
  private stood = { y: -Infinity, time: -Infinity };
  private verdict: { at: Vec3; me: Vec3; dyn: number; way: Way } | null = null;
  private ask: Question | null = null;
  private planner: WayPlanner | null = null;
  private waitsAt = -Infinity;
  /** When he last wanted to ask a new question, and since when he has wanted it. */
  private askAt = -Infinity;
  private askSince = -Infinity;

  private owed = false;
  private owedSince = 0;
  private shotAt = -Infinity;
  private lost = 0;
  private active = false;
  /** s without a verdict about where he stands. */
  private openFor = 0;
  /** `unreachable` was set from here. */
  private forced = false;

  private spot: Vec3 | null = null;
  private bad: Vec3[] = [];
  private lookAt = 0;
  private best = Infinity;
  private bestAt = 0;
  private search: { k: number; from: Vec3; spare: Vec3 | null; since: number } | null = null;
  private none: { until: number; from: Vec3 } | null = null;
  /** When he last wanted a share of the search budget, and when he last got one. */
  private soughtAt = -Infinity;
  private turnAt = -Infinity;
  private claimed: Map<Answer, Vec3> | null = null;
  /** For the tests: the steps the last answer took, and the hits turned. */
  steps = 0;
  turned = 0;

  constructor(private readonly host: AnswerHost) {}

  // ---------------------------------------------------------------- what reaches him
  /** A hit, before it does anything: how much of its damage he may lose (Infinity: all of it; 0: it is turned). A blow of the
   *  sword is never touched: who strikes it stands before him. */
  allows(ctx: SimContext, hit: HitInfo): number {
    const lost = this.count(); // (before this hit takes his health down again, whoever strikes it)
    const p = ctx.player;
    if (!p || hit.attackerId !== p.id) return Infinity;
    const thrown = isThrownHit(hit), far = thrown || hit.kind === 'fire';
    // (burning ground tells him nothing about where the player is now)
    if (thrown || !far) this.mark(ctx, p, thrown && isPhased(p) ? ((hit as MechanicsHitInfo).thrownFrom ?? setOut(ctx, p, hit.pos)) : null);
    this.owe(ctx);
    if (!far || !this.limited(ctx)) return Infinity;
    const left = Math.max(0, ANSWER.health - lost);
    if (left === 0) this.turned++;
    return left;
  }
  /** What he has lost since his last answer. It goes with his wounds: made whole again, by whatever it was, he has lost nothing. */
  private count(): number {
    const self = this.host.self;
    if (self.hp() >= self.maxHp()) this.lost = 0;
    return this.lost;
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
    this.mark(ctx, p, im.from);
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
  /** Where the player is. One in Phase is for him where his throw set out (`from`: his chest then), and nowhere without one. */
  private mark(ctx: SimContext, p: Actor, from: Vec3 | null = null): void {
    const phased = isPhased(p);
    let at: Omit<Him, 'time' | 'stand' | 'live'>;
    if (phased) {
      if (!from) return;
      const feet = from.y - PLAYER_H * 0.6, floor = groundTopY(ctx.physics, from.x, from.z, from.y), grounded = Math.abs(floor - feet) < 0.5;
      const pos = { x: from.x, y: grounded ? floor : feet, z: from.z };
      at = { pos, grounded, chest: { ...from }, eye: { x: pos.x, y: pos.y + PLAYER_H - 0.1, z: pos.z } };
    } else {
      const motor = isPlayerActor(p) ? p.motor : null;
      at = { pos: { ...p.pos }, grounded: motor ? motor.grounded : true, chest: { ...(motor ? motor.center() : chestOf(p)) }, eye: { x: p.pos.x, y: p.bounds().max.y - 0.1, z: p.pos.z } };
    }
    if (this.him && distXZ(this.him.pos, at.pos) > ANSWER.sameSpot) this.high.y = -Infinity;
    if (at.pos.y >= this.high.y || ctx.time - this.high.time > 2) this.high = { y: at.pos.y, time: ctx.time };
    this.him = { ...at, stand: this.under(ctx, at.pos, at.grounded), live: !phased, time: ctx.time };
    this.fresh = true;
  }

  /** The spot to ask about for one at `pos`. In the air: the floor under him within a jump, but not one far below where he has
   *  just stood: he is judged by that until he comes down, and a jump makes nobody reachable. */
  private under(ctx: SimContext, pos: Vec3, grounded: boolean): Vec3 | null {
    if (grounded) {
      this.stood = { y: pos.y, time: ctx.time };
      return pos;
    }
    const y = groundTopY(ctx.physics, pos.x, pos.z, pos.y + 0.05);
    if (pos.y - y > PLAYER_JUMP) return null;
    if (ctx.time - this.stood.time <= ANSWER.aloft && y < this.stood.y - ANSWER.fallen) return null;
    return { x: pos.x, y, z: pos.z };
  }

  // ---------------------------------------------------------------- can he be reached?
  /** What he goes by. 'open': nobody has asked about where the player stands now, or the search is still running. */
  private reach(ctx: SimContext): Way | 'open' {
    const h = this.him;
    if (!h) return 'open';
    if (this.near(ctx, h)) return 'yes';
    if (this.beyond(ctx, h)) return 'no';
    const v = this.holds(ctx, h) ? this.verdict!.way : null;
    return v === 'no' || this.halted(ctx) ? 'no' : v ?? 'open';
  }
  /** Does the limit protect him? A 'no' does until the next verdict, however the player hops and runs meanwhile, unless he has
   *  come down or no verdict can be had. No headway does only where he cannot simply walk to him: on open ground it says no more
   *  than that the player is the faster. */
  private limited(ctx: SimContext): boolean {
    const h = this.him, v = this.verdict;
    // (within his reach counts only as he knows it now: burning ground tells him nothing, and the player may be long gone)
    if (!h || (ctx.time - h.time <= FIXED_DT * 1.5 && this.near(ctx, h))) return false;
    if (this.beyond(ctx, h)) return true;
    if (v?.way === 'no' && (this.holds(ctx, h) || (this.openFor <= ANSWER.openMax && h.pos.y >= v.at.y - ANSWER.fallen))) return true;
    return this.halted(ctx) && !this.open(ctx, h);
  }
  /** Within a cut's reach: whatever the planners say. */
  private near(ctx: SimContext, h: Him): boolean {
    const self = this.host.self;
    return Math.abs(h.pos.y - self.pos.y) <= 1 && distXZ(h.pos, self.pos) <= slashReach() && ctx.physics.lineOfSight(chestOf(self), h.chest);
  }
  /** Outside his box and out of a cut's reach from inside it: whatever the planners say, he may not go there. */
  private beyond(ctx: SimContext, h: Him): boolean {
    return this.host.box !== null && !this.host.reaches(ctx, h.pos);
  }
  /** No headway for 2 s: but not when that was only said from here, nor while he waits his turn at a climb. */
  private halted(ctx: SimContext): boolean {
    return this.host.stuck() && !this.forced && ctx.time - this.waitsAt > 0.5;
  }
  /** The player is on (or in the air over) ground the red has a line to that he can walk, as far as canWalk looks: it judges every
   *  step and the height of the end, so a hillside is open and a cliff is not. Farther off, only at the red's own height. */
  private open(ctx: SimContext, h: Him): boolean {
    const phys = ctx.physics, me = this.host.self.pos, y = groundTopY(phys, h.pos.x, h.pos.z, h.pos.y + MOVE.stepHeight);
    const k = (WALK_LINE.max - 0.1) / Math.max(distXZ(h.pos, me), 0.01);
    if (k >= 1) return canWalk(phys, me, { x: h.pos.x, y, z: h.pos.z });
    if (Math.abs(y - me.y) > ANSWER.fallen) return false;
    const x = me.x + (h.pos.x - me.x) * k, z = me.z + (h.pos.z - me.z) * k;
    return canWalk(phys, me, { x, y: groundTopY(phys, x, z, Math.max(me.y + ANSWER.fallen, phys.terrainHeight(x, z) + MOVE.stepHeight)), z });
  }
  /** Is the verdict about the two spots they are on now? A jump on it is still on it; a jump down from it is not, and
   *  a way there says nothing about one who has climbed above it (higher than a jump, if he is in the air). His own counts by its
   *  height alone: every step of a stair is another surface. */
  private holds(ctx: SimContext, h: Him): boolean {
    const v = this.verdict;
    if (!v || v.dyn !== ctx.physics.dynamicVersion() || h.pos.y < v.at.y - ANSWER.fallen) return false;
    if (v.way !== 'no' && h.pos.y > v.at.y + (h.grounded ? ANSWER.fallen : PLAYER_JUMP)) return false;
    if (this.host.grounded() && Math.abs(this.host.self.pos.y - v.me.y) > ANSWER.fallen) return false;
    return (h.grounded ? dist3(h.pos, v.at) : distXZ(h.pos, v.at)) <= ANSWER.sameSpot;
  }
  /** Every step while alert or searching, after he has acted: his own pursuit has the step's route query first. */
  think(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p) return this.forget();
    if (this.host.felt() || this.host.told(ctx.time)) this.mark(ctx, p);
    const h = this.him, held = !!h && this.holds(ctx, h), standing = this.host.grounded();
    if (held && standing) this.fresh = false; // (a hit lifts him off his feet: what it told him is asked when he is back on them)
    if (h && h.stand && !held && !this.ask && (this.fresh || this.active) && standing && !this.beyond(ctx, h) && this.mayAsk(ctx)) {
      this.fresh = false; // (and not before: what could not be asked yet stays to be asked)
      this.ask = { at: { ...h.stand }, me: { ...this.host.self.pos }, surf: this.host.surface(ctx), dyn: ctx.physics.dynamicVersion(), legs: null, route: true, ground: true, unsure: false, asker: newWayAsker(), steps: 0 };
    }
    // (one last seen in the air a second ago has landed somewhere)
    if (!h || held) this.openFor = 0;
    else if (h.grounded || ctx.time - h.time > 1) this.openFor += ctx.dt;
    if (this.ask) this.inquire(ctx, this.ask);
    // (what he has lost stays counted until he has answered or the player is really within his reach: that there is a way clears nothing)
    // (… really: at his own place, known from this very step; the red may stand where the player was a while ago)
    if (h && h.live && h.time === ctx.time && this.near(ctx, h)) this.lost = 0;
    if (this.reach(ctx) === 'yes') {
      this.owed = false;
      if (this.active) this.leave();
    }
  }
  /** May he ask a new question now? One a step for all reds of a simulation (its first step costs the most); who has waited longest
   *  goes first. One under way goes on beside it. */
  private mayAsk(ctx: SimContext): boolean {
    const s = shareOf(ctx), now = ctx.time, gap = FIXED_DT * 1.5;
    if (now - this.askAt > gap) this.askSince = now;
    this.askAt = now;
    s.askers.add(this);
    for (const a of s.askers) {
      if (now - a.askAt > gap) s.askers.delete(a); // (he no longer wants to)
      else if (a.askSince < this.askSince) return false;
    }
    if (s.asked) return false;
    s.asked = true;
    s.askers.delete(this);
    this.askAt = -Infinity;
    return true;
  }
  /** Each step the question under way: the ground under nav's route, stretch by stretch, and if that fails (the first 'none' ends
   *  it) or there is no route, the way on foot from him to the player. */
  private inquire(ctx: SimContext, q: Question): void {
    q.steps++;
    q.legs ??= this.plan(ctx, q);
    if (!q.legs) return;
    let way: Way | null = q.legs.length ? this.onFoot(ctx, q, q.legs[0]) : 'yes';
    if (!way) return;
    if (q.route) {
      q.unsure ||= way === 'unsure';
      q.legs.shift();
      if (way !== 'no' && q.legs.length) return;
      if (way === 'no' || q.unsure) {
        q.unsure &&= way !== 'no';
        q.route = false;
        q.legs = [{ from: q.me, to: q.at }];
        q.ground = q.surf === GROUND && surfaceAt(ctx.physics, q.at) === GROUND;
        return;
      }
    } else if (way === 'no' && q.unsure) way = 'unsure';
    this.verdict = { at: q.at, me: q.me, dyn: q.dyn, way };
    this.openFor = 0;
    this.steps = q.steps;
    this.ask = null;
    // (there is a way now: whoever set "no headway", it was about the old place)
    if (way === 'yes' && this.active) {
      this.forced = false;
      this.host.unstick();
    }
  }
  /** What has to be walked: the stretches of nav's route on the ground, else the whole way. null: nav has no query left this step. */
  private plan(ctx: SimContext, q: Question): Question['legs'] {
    const phys = ctx.physics, theirs = surfaceAt(phys, q.at);
    // (one roof: the foot planner knows no floor more than GRID.deckAbove over the terrain and would say "none")
    if (theirs === q.surf && theirs !== GROUND) return [];
    if (theirs !== q.surf) {
      let r = this.host.route(theirs);
      if (r?.[0]?.from !== q.surf) {
        if (!routeTicket(phys, ctx.time)) return null;
        r = navFor(phys).route(q.me, q.surf, q.at, theirs);
      }
      if (r) {
        // (nav takes all terrain for one surface: a link may start on top of the very ledge he cannot get up)
        const legs: { from: Vec3; to: Vec3 }[] = [];
        let from = q.me, on = q.surf;
        for (const l of r) {
          if (on === GROUND) legs.push({ from, to: l.start });
          from = l.end;
          on = l.to;
        }
        if (on === GROUND) legs.push({ from, to: q.at });
        return legs;
      }
    }
    q.route = false;
    q.ground = theirs === q.surf;
    return [{ from: q.me, to: q.at }];
  }
  /** Can he walk it? null: still searching. */
  private onFoot(ctx: SimContext, q: Question, leg: { from: Vec3; to: Vec3 }): Way | null {
    const phys = ctx.physics;
    // (from the far end back to him: a perch has little ground round it, so a "no" comes quickly)
    const w = wayOnFoot(q.asker, (this.planner ??= footPlanner(phys)), leg.to, leg.from, ctx.time, GRID.maxRise + 0.1);
    if (w === 'unknown') return null;
    if (w === 'unproven') return 'unsure';
    // (a stair steeper than its cells allow, 0.9 m over 1.5 m, is none to it, and to nav one that starts with a low step from
    // the terrain: the bounded look along the straight line judges every single step. Off that line both stay blind.)
    if (w !== 'none' || canWalk(phys, leg.from, leg.to)) return 'yes';
    return q.ground && jumpsOver(phys, leg.from, leg.to) ? 'unsure' : 'no';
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
    }
    if (r === 'yes' || r === 'unsure' || (r === 'open' && this.openFor > ANSWER.openMax) || now - h.time > ANSWER.forget) {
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
      // (he stands for a short search; a longer one goes on beside what he does today, and so does that of one who found nothing before)
      if (s === 'looking') return !this.none && now - this.search!.since <= ANSWER.stand;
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
  /** Is it his turn to search? Who has gone longest without one goes first, so nobody starves; what he leaves goes to the next. */
  private turn(ctx: SimContext): boolean {
    const s = shareOf(ctx);
    this.soughtAt = ctx.time;
    s.seekers.add(this);
    for (const a of s.seekers) {
      if (ctx.time - a.soughtAt > ctx.dt * 1.5) s.seekers.delete(a); // (he has stopped searching)
      else if (a.turnAt < this.turnAt) return false;
    }
    if (s.spent >= ANSWER.lines) return false;
    this.turnAt = ctx.time;
    return true;
  }
  /** The search for a place, ANSWER.lines a step for all reds together. The nearest within a second's run that covers with a
   *  margin; else the nearest that covers at all. null: there is none. */
  private look(ctx: SimContext, h: Him): Vec3 | 'looking' | null {
    const me = this.host.self.pos, s = (this.search ??= { k: 0, from: { ...me }, spare: null, since: ctx.time });
    if (!this.turn(ctx)) return 'looking';
    const share = shareOf(ctx), floor = this.host.grounded() ? me.y : groundTopY(ctx.physics, me.x, me.z, me.y);
    const away = distXZ(h.pos, s.from) > 0.01 ? yawToward(h.pos, s.from) : 0;
    for (; s.k < PLACES.length; s.k++) {
      if (share.spent >= ANSWER.lines) return 'looking';
      const c = PLACES[s.k];
      if (s.spare && c.r > ANSWER.run) break;
      const g = this.place(ctx, s.from, floor, away + c.a, c.r);
      if (!g || !this.hidden(ctx, g, h) || !this.walks(ctx, g)) continue;
      if (this.margin(ctx, g, h)) {
        this.search = null;
        this.soughtAt = -Infinity;
        return g;
      }
      s.spare ??= g;
    }
    // (noted some steps ago: another red may have taken it since, and the player may have moved)
    if (s.spare && !(this.free(ctx, s.spare) && this.hidden(ctx, s.spare, h))) {
      this.search = { k: 0, from: { ...me }, spare: null, since: s.since };
      return 'looking';
    }
    this.search = null;
    this.soughtAt = -Infinity;
    return s.spare;
  }
  /** Has no other red taken it? */
  private free(ctx: SimContext, g: Vec3): boolean {
    for (const [a, s] of claims(ctx.physics)) if (a !== this && distXZ(s, g) < ANSWER.apart) return false;
    return true;
  }
  /** Footing for his body, on his own ground (`floor`: how high he stands), that nobody else has taken. */
  private place(ctx: SimContext, from: Vec3, floor: number, yaw: number, r: number): Vec3 | null {
    const phys = ctx.physics, x = from.x + Math.sin(yaw) * r, z = from.z + Math.cos(yaw) * r, box = this.host.box;
    if (box && (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z)) return null;
    const g = r > 0 ? { x, y: groundTopY(phys, x, z, from.y + 3), z } : { ...from };
    if (floor - g.y > TACTICS.defensiveMaxDrop) return null; // (he would never walk down there: it must not cost a walk)
    if (Math.abs(g.y - from.y) > 4 || this.bad.some((b) => distXZ(b, g) < 1)) return null;
    if (!this.free(ctx, g) || hazardAt(phys, g, STEER.hazardMargin)) return null;
    return phys.isFree(bodyBox({ pos: { x, y: g.y + MOVE.stepHeight + 0.05, z }, radius: R, height: H - MOVE.stepHeight - 0.05 })) ? g : null;
  }
  /** Can he simply run there: no edge or hazard on the straight line, no wall he cannot round, nobody standing on it? */
  private walks(ctx: SimContext, g: Vec3): boolean {
    const me = this.host.self.pos, d = distXZ(me, g);
    if (d < 0.05) return true;
    shareOf(ctx).spent += ANSWER.walk * d;
    if (surfaceTravel(ctx.physics, me, { x: (g.x - me.x) / d, y: 0, z: (g.z - me.z) / d }, d, TACTICS.defensiveMaxDrop, false) < d - 0.25) return false;
    if (!canWalk(ctx.physics, me, g)) return false;
    return !ctx.actors.some((a) => a !== this.host.self && a.alive() && distXZ(a.pos, g) < 2 * R + 0.1 && Math.abs(a.pos.y - g.y) < H);
  }
  /** Out of his line, chest and head: from his eye, from where his throws start, and from as high as he has just hopped. */
  private hidden(ctx: SimContext, g: Vec3, h: Him): boolean {
    const head = { x: g.x, y: g.y + HEAD, z: g.z }, chest = { x: g.x, y: g.y + CHEST, z: g.z };
    const lift = ctx.time - this.high.time <= 2 ? this.high.y - h.pos.y : 0;
    for (const e of lift > 0.5 ? [{ x: h.eye.x, y: h.eye.y + lift, z: h.eye.z }, h.eye, h.chest] : [h.eye, h.chest]) for (const t of [head, chest]) {
      shareOf(ctx).spent++;
      if (ctx.physics.lineOfSight(e, t)) return false;
    }
    return true;
  }
  /** … and also if he takes a step to either side, or leans out toward it? */
  private margin(ctx: SimContext, g: Vec3, h: Him): boolean {
    const l = distXZ(h.pos, g) || 1, ux = (g.x - h.pos.x) / l, uz = (g.z - h.pos.z) / l;
    for (const [dx, dz] of [[ux, uz], [-uz, ux], [uz, -ux]]) for (const y of [HEAD, CHEST]) {
      shareOf(ctx).spent++;
      if (ctx.physics.lineOfSight({ x: h.eye.x + dx, y: h.eye.y, z: h.eye.z + dz }, { x: g.x, y: g.y + y, z: g.z })) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- the ways out
  /** It is over for now: he does what he does today. What he has lost since his last answer stays counted. */
  private leave(): void {
    this.active = this.owed = false;
    this.none = null;
    this.bad.length = 0;
    this.drop(false);
    this.unforce();
  }
  private unforce(): void {
    if (this.forced) this.host.unstick();
    this.forced = false;
  }
  /** Unaware again: he does nothing more about it, but what he has lost and what he knows of the way stay (a pause of the player's
   *  is no answer of his). */
  pause(): void {
    this.leave();
    this.ask = null;
    this.fresh = false;
  }
  /** Death, a stand-down, the player dead, retired: of the player and the way to him nothing is left. The count stays: it goes with
   *  the wounds, and a survivor keeps those. */
  forget(): void {
    this.pause();
    this.him = this.verdict = null;
    this.openFor = 0;
    this.shotAt = this.waitsAt = this.high.y = this.high.time = this.stood.y = this.stood.time = -Infinity;
  }
  /** For the tests and the measurement. */
  state(): { active: boolean; way: Way | null; asking: boolean; lost: number; spot: Vec3 | null } {
    return { active: this.active, way: this.verdict?.way ?? null, asking: this.ask !== null, lost: this.count(), spot: this.spot };
  }
}

const claims = (phys: PhysicsWorld): Map<Answer, Vec3> => {
  let m = taken.get(phys);
  if (!m) taken.set(phys, (m = new Map()));
  return m;
};
/** Does the line a → b pass within `r` of `c`? */
function passes(a: Vec3, b: Vec3, c: Vec3, r: number = ANSWER.missPast): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y, a.z + dz * t - c.z) <= r;
}
/** Where the player's throw that struck at `at` set out: a hit does not say, so it is his last launch whose line passes there. */
function setOut(ctx: SimContext, p: Actor, at: Vec3): Vec3 | null {
  const all = earsFor(ctx).flights;
  for (let i = all.length - 1; i >= 0; i--) {
    const { ownerId, pos, vel } = all[i];
    if (ownerId === p.id && passes(pos, { x: pos.x + vel.x * 2, y: pos.y + vel.y * 2, z: pos.z + vel.z * 2 }, at, ANSWER.missNear)) return pos;
  }
  return null;
}
/** Does nothing stand between two spots, on the straight line, but solids his steering jumps (up to JUMP_CLEARANCE) and drops it
 *  takes (STEER.maxDrop, in safeFooting)? Bounded, no search, as canWalk (of a longer line the first WALK_LINE.max metres); not "he
 *  gets there", only "a 'none' proves nothing". */
function jumpsOver(phys: PhysicsWorld, from: Vec3, to: Vec3): boolean {
  const whole = distXZ(from, to), far = whole > WALK_LINE.max, len = far ? WALK_LINE.max : whole;
  const n = Math.max(1, Math.ceil(len / WALK_LINE.step)), k = far ? len / whole : 1, at = { ...from };
  for (let i = 1; i <= n; i++) {
    const x = from.x + ((to.x - from.x) * k * i) / n, z = from.z + ((to.z - from.z) * k * i) / n;
    if (!safeFooting(phys, at, x, z)) return false;
    const g = groundTop(phys, x, z, at.y + JUMP_CLEARANCE), rise = g.y - at.y;
    // (terrain is never jumped: a step of it, or a bank too steep to walk, is a wall; nor is a tree stump)
    if (g.trunk || (!g.solid && (rise > MOVE.stepHeight || (rise > 0.01 && phys.terrain.normal(x, z).y < WALK_NORMAL_Y)))) return false;
    if (!phys.isFree(bodyBox({ pos: { x, y: g.y + MOVE.stepHeight + 0.05, z }, radius: R, height: H - MOVE.stepHeight - 0.05 }))) return false;
    at.x = x;
    at.y = g.y;
    at.z = z;
  }
  return far || Math.abs(at.y - to.y) <= MOVE.stepHeight + 0.05; // (nobody has looked at the end of a longer one)
}
