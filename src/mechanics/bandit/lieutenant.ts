// THE BANDIT LIEUTENANT (ninja class 'lieutenant'): the bandits' leader, first gatekeeper of the sakura maze, met with two
// ordinary bandits. A bandit in everything but his fight (senses, leash, walking, coming down from ledges: bandit.ts), and
// his fight asks ONE question at a time:
//   THE REAPING SWING  'sweep' tell 0.8 s → a step and a wide cut round him → a long opening. Nothing stops it: dodge it
//                      (roll through, jump it, get out of reach). After one or two ordinary swings, never twice running,
//                      never begun at a player it cannot reach.
//   THE GUARD          between attacks, for at most 2 s, blade upright: light swings and thrown weapons bounce off his front;
//                      ONE heavy stroke breaks it (as the Ronin's plain guard). Two bounces draw his ordinary swing.
//   THE CLEAVER SWING  the bandit's own.
// His men start no swing while he guards, winds the reaping swing up or recovers from it, and the three never show two
// warnings at once (bandit.ts LEADER_OF_SQUAD). After an attack he steps back and leaves them their turn.
//   A PLAYER ON A PERCH he cannot reach: his guard stays up toward him for as long as it lasts, his men line up behind him or
//                      behind something solid a few steps away, and nothing begins until the player has landed.
//
// FOR LEVEL AUTHORS (the Mechanics Lead's rules):
//   - placed with two ordinary bandits of his own group, and never with the Bandit King's group id: the King's rules for his
//     henchmen and the lieutenant's for his men do not go together;
//   - no place within 26 m of his ground that a player can stand on and he cannot walk to (a shuriken finds its target up to
//     24 m away, COMBAT.throwAutoRange; it flies on farther, with nobody aimed at);
//   - a stair steeper than about 31 degrees, or with odd treads, counts as NO way up for him (groundPath.ts GRID.maxRise: 0.9 m
//     between cells 1.5 m apart): he holds his guard at its foot instead of climbing;
//   - no wall within a step of where his men line up, 1.5 m behind him, seen from any height a player can stand on: in 20
//     one-minute stands a man lost up to 32 health there, elsewhere at most 24;
//   - 1.90 m of headroom wherever he is to walk.
import { MAX_WALK_SLOPE_DEG, type Actor, type CharacterView, type EnemySpawn, type HitInfo, type Level, type SimContext } from '../../core/contract';
import { angleDiff, clamp, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { groundTopY, JUMP_CLEARANCE, type SteerResult } from '../enemies/steer';

import { Health, isThrownHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import type { EnemyDeps } from '../shared/enemy';
import { facingWedge, type Wedge } from '../shared/hitbox';
import { yawToward } from '../shared/targeting';
import { onStarGuard, SWORD, underStarRule, type StarEvasion, type StarThrow } from '../shared/starGuard';
import { BANDIT, MOVE, STAR } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { GRID, GroundPlanner, isPartial, PENDING } from './groundPath';
import { BANDIT_AI, BanditActor, LEADER_OF_SQUAD, R, type SquadLeader } from './bandit';
import { wadeSpeed } from './water';

export const LIEUTENANT = {
  hp: 130, // the lead's choice from 90 / 110 / 130, at the maze's 4 hearts: the only one at which a reader sees the guard twice
  height: 1.9, // m, his drawn height (his men: 1.7)
  swingRadius: 2.4, // his ordinary swing reaches as far as his own long cleaver, not the bandit's 1.6 (Characters measures the tip)
  reap: {
    telegraph: 0.8,
    lock: 0.2, // s before the cut from which he no longer turns
    turnRate: 2.5, // rad/s during the tell until then
    step: 1.2, // m, taken over the end of the tell
    stepTime: 0.35, // s
    active: 0.15,
    recover: 1.3, // the opening
    radius: 2.4, // his blade's reach from his centre (Characters' drawn tip decides in the end)
    arcDeg: 220,
    low: 0.3, // m above his feet: the cut's band, waist-high — feet above `high` clear it
    high: 1.2,
  },
  guard: {
    arcDeg: 55, // half-angle of his closed front, the heavy samurai's and the Ronin's
    max: 2, // s it stays up at most
    min: 0.8, // s before he attacks out of it (min … max drawn per guard, up to `hold`)
    hold: 1.6,
    again: 0.5, // s lowered before he may raise it again
    range: 3.2, // m: he raises it at a player this near
    walkIn: 1.8, // m/s behind it
    bounces: 2, // light swings into it that draw his ordinary swing…
    bounceWindow: 1.2, // …within this long
    stagger: 1.4, // s, broken
  },
  /** THE RUN-IN: behind his guard he comes at walkIn, so one who keeps backing away was never struck. Out of his swing's reach for `after` s with the
   *  guard up, over several guards if need be (one who walks off is out of its range before that): he lowers it, runs in and attacks, told in full like every attack of his. */
  runIn: {
    on: true, // (off only to measure what it cures)
    after: 1, // s
    most: 3, // s he runs at most before he takes his guard up again
  },
  /** STARS (shared/starGuard.ts): the first lands, then his guard is up toward the thrower, and after one from farther than STAR.near he comes on behind it. */
  stars: {
    walkIn: 4, // m/s behind it on land (in water: his full wading speed)
    most: 32, // health the player's stars may take from him: then they glance off his guard until the player's sword has cut him
    useless: 6, // stars in a row that did nothing to him, whatever turned them: the last of them says that only the sword helps, as the limit does (the captain: a pouch and one)
    walkBack: 5.5, // …after a thrower who backs away (at 4 one who walked backwards killed him, a star every 3.2 s)
  },
  /** s after his attack before he attacks again: his men's turn while one lives, else a breath. */
  yieldMen: 2.2,
  yieldAlone: 0.4,
  stepBack: 4.2, // m he falls back to while it is their turn
  crowd: 2.2, // m: a player who stays this close on him gets the guard instead
  finishHpFrac: 0.5,
  /** A PLAYER ON A PERCH they cannot reach (more than BANDIT_AI.overhead up, no way to walk there): he raises his guard
   *  toward him for as long as it lasts (nobody is in reach to read it) and falls back until it covers the men behind him. */
  perch: {
    on: true, // (off only to measure what it cures)
    hurry: 4.5, // m/s, getting there
    slope: 0.45, // he stands back this far that a throw at the second man behind him falls no steeper
    near: 7, // m, at least (nearer, a few steps sideways up there open the line past him)…
    far: 12, // …and at most
    lost: 4, // s without a sight of him: over
    stepNear: 3.5, // m: he stands this close below him…
    stepWait: 1.5, // …this long in vain: out of reach, though less than BANDIT_AI.overhead up
    stepKeep: 3, // m round that place in which it stays so: up there again, the guard is up at once…
    stepLose: 3.5, // …and, once it is up, stays up this far from it
    gain: 0.5, // m nearer to the player than ever in this try: that is headway, less is not
    stepDrop: 0.8, // m: a player no higher than this, once he walks on, is within his swing again (it goes up at BANDIT_AI.swingDy)
    hop: 1.5, // s up there without standing (a jump is no perch, a wall he hangs on is)
  },
  // the order of his attacks (the lead's choice from lieutenant.measure.test.ts's rows)
  opensWithReap: false,
  reapChance: 0.5, // that the reaping swing follows ONE ordinary swing (after two it always does)
  answers: true, // a broken guard is answered: out of the stagger he attacks at once, without raising it again first
  answerWithin: 0.6, // s he tries to
  menFirst: 4, // s at the start of the fight that belong to his men: he hangs back (a player close on him meets the guard)
  drawnAny: false, // two bounces draw whichever attack is next, not always the ordinary swing
} as const;

/** The motor's own rule for steep ground (core/physics.ts, stepAxis): no step up terrain steeper than this, its gradient taken over
 *  this half-length at the body's leading edge. */
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const GRADE_BASE = 0.35;

/** What breaks a raised guard: what breaks the Ronin's PLAIN guard (wanderer.ts breaks()), so that the one teaches the other.
 *  Any `heavy` blow: the heavy stroke, the launcher, a counter after a perfect dodge (light or heavy) — and, not to be told
 *  from that counter, a well-timed third swing — and the charged spin, the sprint attack, the drop attack, a direct Fire. And
 *  the slide's leg cut, which takes him down. */
export function breaksGuard(hit: HitInfo): boolean {
  const m = hit as MechanicsHitInfo;
  if (hit.kind === 'fire') return isThrownHit(hit) && m.splash !== true;
  return !!hit.heavy || !!m.pierce || hit.kind === 'spin' || hit.kind === 'sprintSlash' || hit.kind === 'drop' || hit.kind === 'legSweep';
}

/** The bandits' ground planner, in the words of the shared question. (1: a route ends on a floor within 1 m of the goal's height.) */
const wayPlanner = (p: GroundPlanner): WayPlanner => ({
  path: (from, to, now) => {
    const r = p.path(from, to, 1, now);
    if (r === PENDING) return 'unknown';
    if (isPartial(r)) return 'unproven';
    return r ?? 'none';
  },
});

export class LieutenantActor extends BanditActor implements SquadLeader {
  override readonly health = new Health(LIEUTENANT.hp);
  protected override readonly stand = LIEUTENANT.height;
  /** Shared isMajorEnemy: a stealth strike is never a kill. */
  readonly major = true;
  private reaping = false;
  private swings = LIEUTENANT.opensWithReap ? 2 : 0; // ordinary swings since the last reaping swing
  private guardUp = false;
  private guardT = 0;
  private guardLen = 0;
  private guardAgain = -Infinity;
  private bounced: number[] = [];
  private broken = false;
  private yieldUntil = -Infinity;
  private opened = false;
  private siege: Vec3 | null = null;
  private siegeSeen = -Infinity;
  private siegeAsk = -Infinity;
  private upT = 0;
  /** s he has stood close below a player too high for his swing, all told, near one place (`belowAt`): the player's pacing up there
   *  and hopping off and on do not start it over. */
  private belowT = 0;
  private belowAt: Vec3 | null = null;
  private belowY = 0;
  /** HIS LEGS HAVE THE LAST WORD: the look ahead knows slopes, heights and room, not all they refuse (deep water, tops that shed him).
   *  `balk`: where it says he can walk, the nearest he has come to the player in this try, and s without headway (HIS headway: the
   *  player's pacing and hopping up there do not touch it). `vain`: then he believes it no longer, until the player has left the place
   *  (`belowAt`). `wentAt`: when he last walked straight at the player. */
  private balk: { near: number; t: number } | null = null;
  private vain = false;
  private wentAt = -Infinity;
  /** The player's place where he stood below him in vain or was hit from up there. His legs' word counts there, not the grid's
   *  (its cells are 1.5 m: a steep bank of 1.2 m looks like two easy steps to it). */
  private stepSpot: { at: Vec3 } | null = null;
  private wayUp: WayPlanner | null = null;
  private readonly perchAsk = newWayAsker();
  /** Seconds left in which he answers his broken guard. They run from the end of his stagger (or fall), whatever the player does. */
  private answer = 0;
  /** Where the last star was thrown from, and was that beyond the reach of his fight; is he coming on behind his guard in this step? */
  private starFar = false;
  /** What the player's stars have taken from him since the player's sword last cut him. */
  private starsTaken = 0;
  private starFrom: Vec3 | null = null;
  private starWalk = false;
  /** Where he took the thrower to be a step ago; does that place move away from him? */
  private starAt: Vec3 | null = null;
  private starBack = false;
  /** s the player has kept out of his reach before the raised guard; he runs in until then. */
  private outT = 0;
  private runUntil = -Infinity;
  /** Bench counters. */
  readonly stats = { guards: 0, breaks: 0, bounces: 0, reaps: 0, swings: 0, sieges: 0 };

  // ---------------------------------------------------------------- the guard
  guardLevel(): 'deflect' | 'open' {
    return this.guardUp && this.action === 'none' && this.alive() ? 'deflect' : 'open';
  }
  guardBroken(): boolean {
    return this.alive() && this.broken && this.action === 'stagger';
  }
  inFront(p: Vec3): boolean {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    return dx * dx + dz * dz < 1e-9 || Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz))) <= (LIEUTENANT.guard.arcDeg * Math.PI) / 180 + 1e-9;
  }
  private lower(ctx: SimContext): void {
    if (!this.guardUp) return;
    this.guardUp = false;
    this.guardAgain = ctx.time + LIEUTENANT.guard.again;
  }
  /** LETS GO: where the player threw at him from, up out of his reach. As long as he stays there he is not left alone: each throw would call him back, and
   *  send his men to and fro. One who sits up there and does nothing he leaves. */
  private thrownFromUp: Vec3 | null = null;
  protected override keepAfter(ctx: SimContext, from?: Readonly<Vec3>): void {
    super.keepAfter(ctx);
    if (!from) return;
    // (the ground he threw from, not where he is by the time it strikes)
    const y = groundTopY(ctx.physics, from.x, from.z, from.y);
    if (y - this.pos.y > BANDIT_AI.overhead) this.thrownFromUp = { x: from.x, y, z: from.z };
  }
  /** (asked every step, update(): once the player has left the place it is over, also if he comes back) */
  protected override heldHere(ctx: SimContext): boolean {
    const p = ctx.player;
    if (this.thrownFromUp && (!p || !p.alive() || distXZ(p.pos, this.thrownFromUp) > LIEUTENANT.perch.stepKeep || p.pos.y - this.pos.y <= BANDIT_AI.overhead)) this.thrownFromUp = null;
    return this.thrownFromUp !== null;
  }
  /** SquadLeader: he is after the player now. */
  fights(): boolean {
    return this.alive() && this.awareness() === 'alert';
  }
  besieged(): Readonly<Vec3> | null {
    // (a step up: as long as he holds his place himself, his men hold theirs. Running out of the line at every hop cost them their turns)
    if (this.siege && this.upT < LIEUTENANT.perch.stepWait && this.siege.y - this.pos.y <= BANDIT_AI.overhead) return null;
    return this.siege;
  }
  /** Is there no way to walk to `at`? (null: not known yet) Asked from up there DOWN to him, with drops no deeper than the
   *  rises a body walks: the same ways both ways, and a perch's few cells are searched at once where his whole ground is not. */
  private noWayTo(ctx: SimContext, at: Vec3): boolean | null {
    this.wayUp ??= wayPlanner(new GroundPlanner(ctx.physics, R, this.stand, GRID.maxRise));
    const way = wayOnFoot(this.perchAsk, this.wayUp, at, this.pos, ctx.time, GRID.maxRise + 0.1);
    if (way === 'unknown') return null;
    // HIS OWN GUESS, not the shared answer's: none proven, so near by he takes it as none, farther off he goes and sees
    if (way === 'unproven') return distXZ(this.pos, at) < 8;
    return way === 'none';
  }
  /** Going straight on from where he stands NOW to where he halts to fight, does he come within `reach` m of the height of `at`? A
   *  solid he can jump onto counts as a way, as it does for his steering. (On a hill of 30 degrees he does; on a hillside of 45 he
   *  halts 1.5 m off with the player still too high, and at the foot of a steeper bank he does not get there.) */
  private walksInto(ctx: SimContext, at: Readonly<Vec3>, reach: number): boolean {
    return this.walk(ctx, at) && at.y - this.walkY <= reach;
  }
  /** The walk itself: does he get to where he halts? `walkY`: the height of his feet there, or where he is stopped. */
  private walkY = 0;
  private walk(ctx: SimContext, at: Readonly<Vec3>): boolean {
    const l = distXZ(this.pos, at);
    const far = Math.max(0, l - BANDIT_AI.engageDistance);
    const n = Math.ceil(far / 0.25);
    const ux = (at.x - this.pos.x) / Math.max(l, 1e-6);
    const uz = (at.z - this.pos.z) / Math.max(l, 1e-6);
    let y = (this.walkY = this.pos.y);
    for (let i = 1; i <= n; i++) {
      // (every 6 cm, a stride of his legs in one step: on a short bank the whole grade is there for no more than two of them)
      for (let q = 1; q <= 4; q++) {
        const lead = ((i - 1 + q / 4) * far) / n + R;
        if (this.tooSteep(ctx, this.pos.x + ux * lead, this.pos.z + uz * lead, y, ux, uz)) return false;
      }
      const k = (far * i) / n / l;
      const x = this.pos.x + (at.x - this.pos.x) * k;
      const z = this.pos.z + (at.z - this.pos.z) * k;
      let g = groundTopY(ctx.physics, x, z, y + MOVE.stepHeight + 0.05); // (his feet rest on the highest ground under his whole body)
      if (g - y > MOVE.stepHeight) return false; // (ground steeper than his legs go, over a quarter of a metre)
      if (!this.fits(ctx, x, g, z)) {
        // (his body is at it before his middle is: what he would jump onto lies half his width ahead)
        const w = (R + 0.05) / l;
        const top = ctx.physics.groundHeight(x + (at.x - this.pos.x) * w, z + (at.z - this.pos.z) * w, y + JUMP_CLEARANCE);
        if (!top.solid || !this.fits(ctx, x, top.y, z)) return false;
        g = top.y;
      }
      y = this.walkY = g;
    }
    return true;
  }
  /** Would his legs refuse the ground at (x, z), his leading edge, going (ux, uz) with his feet at `y`? */
  private tooSteep(ctx: SimContext, x: number, z: number, y: number, ux: number, uz: number): boolean {
    const t = ctx.physics.terrain;
    if (t.height(x, z) <= y + 0.01) return false;
    const gx = (t.height(x + GRADE_BASE, z) - t.height(x - GRADE_BASE, z)) / (2 * GRADE_BASE);
    const gz = (t.height(x, z + GRADE_BASE) - t.height(x, z - GRADE_BASE)) / (2 * GRADE_BASE);
    return gx * ux + gz * uz > 0 && gx * gx + gz * gz > WALK_GRADE * WALK_GRADE;
  }
  /** (from step height up: the slope before his feet, and a step, are no wall) */
  private fits(ctx: SimContext, x: number, y: number, z: number): boolean {
    const low = MOVE.stepHeight + 0.05;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: y + low, z }, radius: R, height: this.stand - low }));
  }
  /** The perch: begins once the player STANDS out of reach with no way up to him; ends when he has landed within reach, a way
   *  up is found, or he is lost. */
  private watchPerch(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): void {
    if (!LIEUTENANT.perch.on) return;
    if (!t) {
      if (this.siege && ctx.time - this.siegeSeen > LIEUTENANT.perch.lost) this.siege = null;
      return;
    }
    const dy = t.at.y - this.pos.y;
    // A STEP UP, too high for his swing and not yet a perch: the same, once he has stood below him in vain for a moment (a block
    // of that height he jumps onto; a steep bank he does not)
    // (the player has walked away from there: it is over. A hop off the bank and back is no leaving)
    if (this.belowAt && t.actor.view().grounded && distXZ(this.belowAt, t.at) > LIEUTENANT.perch.stepLose) this.leftBelow();
    const off = distXZ(this.pos, t.at);
    // (behind his raised guard he does not try: no such time counts)
    if (!this.siege && this.grounded && dy > BANDIT_AI.swingDy && off <= LIEUTENANT.perch.stepNear) {
      // (one who gains height is on his way up: the wait starts over)
      if (!this.belowAt || this.pos.y - this.belowY > 0.3) {
        this.belowAt = { ...t.at };
        this.belowY = this.pos.y;
        this.belowT = 0;
      }
      this.belowT += ctx.dt;
      if (this.belowT >= LIEUTENANT.perch.stepWait) this.stepSpot = { at: { ...t.at } };
      if (!this.vain && (ctx.time - this.wentAt < 0.1 || off <= BANDIT_AI.engageDistance + 0.3) && this.walksInto(ctx, t.at, BANDIT_AI.swingDy)) {
        if (!this.balk || off < this.balk.near - LIEUTENANT.perch.gain) this.balk = { near: off, t: 0 };
        else this.stalls(ctx, t.at);
      }
    } else if (!this.siege && !this.vain && this.balk && this.grounded && dy > BANDIT_AI.swingDy && ctx.time - this.wentAt < 0.1) this.stalls(ctx, t.at); // (along a shore, looking for a way round: no headway either)
    // The remembered place, judged from where he stands NOW: the guard goes up at a player above his swing whom he does not get at
    // by going on, and comes down only once he would have him well within it: two bars, or it would flicker with every small step.
    // Fallen back onto higher ground he keeps it up, if going on leads him down to the foot of the bank again.
    const S = this.stepSpot;
    let stepUp = false;
    if (S && distXZ(S.at, t.at) <= (this.siege ? LIEUTENANT.perch.stepLose : LIEUTENANT.perch.stepKeep)) {
      const bar = this.siege ? LIEUTENANT.perch.stepDrop : BANDIT_AI.swingDy;
      const vain = this.vain && dy > bar;
      // (behind the guard, the player no longer above him: it is over, whatever lies between them, unless the way to him leads down to
      // where he would be above him again)
      stepUp = vain || (dy > bar ? !this.walksInto(ctx, t.at, bar) : this.siege !== null && (this.walk(ctx, t.at), t.at.y - this.walkY > bar));
    }
    const up = dy > BANDIT_AI.overhead || stepUp;
    this.upT = up ? this.upT + ctx.dt : 0;
    if (!up && !this.siege) return;
    const stands = t.actor.view().grounded;
    if (this.siege) {
      this.siegeSeen = ctx.time;
      this.siege = { ...t.at };
      if (!up && stands) this.siege = null;
      else if (up && !stepUp && stands && ctx.time >= this.siegeAsk) {
        const none = this.noWayTo(ctx, t.at);
        if (none !== null) this.siegeAsk = ctx.time + 2;
        if (none === false) this.siege = null;
      }
      return;
    }
    if ((!stands && this.upT < LIEUTENANT.perch.hop) || (!stepUp && ctx.time < this.siegeAsk)) return;
    const none = stepUp || this.noWayTo(ctx, t.at);
    if (none === null) return;
    this.siegeAsk = ctx.time + 1;
    if (!none) return;
    this.siege = { ...t.at };
    this.siegeSeen = ctx.time;
    this.stats.sieges++;
  }
  protected override moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    if (ctx.player && distXZ(goal, ctx.player.pos) < 0.5) this.wentAt = ctx.time;
    // (in water he is slowed already, and by no more than that)
    const v = this.starWalk && wadeSpeed(ctx.physics, this.pos) === 1 ? Math.min(speed, this.starBack ? LIEUTENANT.stars.walkBack : LIEUTENANT.stars.walkIn) : speed;
    return super.moveTo(ctx, goal, v, arrive);
  }
  private stalls(ctx: SimContext, at: Readonly<Vec3>): void {
    this.balk!.t += ctx.dt;
    if (this.balk!.t < LIEUTENANT.perch.stepWait) return;
    this.vain = true;
    this.stepSpot = { at: { ...at } };
  }
  /** The place below the player, and everything counted there, forgotten. */
  private leftBelow(): void {
    this.belowAt = null;
    this.belowT = 0;
    this.balk = null;
    this.vain = false;
  }
  /** Guard up toward the perch, men behind him: nothing begins until the player has landed. */
  private holdPerch(ctx: SimContext, at: Readonly<Vec3>): void {
    const S = LIEUTENANT.perch;
    this.releaseMelee();
    this.answer = 0;
    this.guardUp = true;
    this.guardT = 0;
    this.bounced = [];
    // his men keep knowing where the player is, behind cover too
    for (const m of this.squad!.members.values()) if (m instanceof BanditActor && m !== this && m.alive()) m.relay(ctx, at, this.siegeSeen);
    const d = distXZ(this.pos, at);
    const back = clamp((at.y - this.pos.y + 0.2) / S.slope, S.near, S.far);
    const l = Math.max(d, 1e-3);
    // (a step up: he holds his place until the player has stayed there a while. Falling back at every hop would cost him his swings)
    if (this.upT < S.stepWait && at.y - this.pos.y <= BANDIT_AI.overhead) {
      this.wantYaw = yawToward(this.pos, at);
      return;
    }
    if (d < back - 0.3) this.moveTo(ctx, { x: this.pos.x + ((this.pos.x - at.x) / l) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - at.z) / l) * 2 }, d < back - 1.5 ? LIEUTENANT.perch.hurry : BANDIT.walkSpeed, 0.2);
    else if (d > back + 4) this.moveTo(ctx, { x: at.x, y: this.pos.y, z: at.z }, LIEUTENANT.guard.walkIn, back);
    this.wantYaw = yawToward(this.pos, at);
  }
  /** SquadLeader: his men hold back now (not for a guard against stars: one every 3 s would silence them all). */
  holds(): boolean {
    return (this.guardLevel() === 'deflect' && !this.starWalk) || (this.reaping && (this.action === 'windup' || this.action === 'active' || this.action === 'recover'));
  }

  // ---------------------------------------------------------------- the player's stars (shared/starGuard.ts)
  protected override starClass(): string {
    return 'lieutenant';
  }
  /** (his guard against the sword, already up, answers a star itself, as ever) */
  override starBusy(ctx: SimContext): boolean | 'star' | 'rise' {
    // (his limit is reached: receiveHit answers, not the guard of 3 s, or one who throws all the time would never be told that only the sword helps now)
    // (and so with the star that makes LIEUTENANT.stars.useless in a row)
    return this.starsSpent() || this.lastUseless(ctx) || this.ownBusy(ctx);
  }
  /** Without this rule and the limit: in his own blow, or his guard against the sword up. */
  private ownBusy(ctx: SimContext): boolean | 'star' | 'rise' {
    return super.starBusy(ctx) || (this.guardLevel() === 'deflect' && !this.starWalk);
  }
  /** Stars in a row that did nothing to him. */
  private useless = 0;
  /** The next star he evades is one too many: it would do nothing anyway (one that would land does). */
  private lastUseless(ctx: SimContext): boolean {
    return this.useless >= LIEUTENANT.stars.useless - 1 && onStarGuard(this.starGuard!, ctx.time) && !this.ownBusy(ctx);
  }
  private starsSpent(): boolean {
    return this.starsTaken >= LIEUTENANT.stars.most - 1e-9 && this.health.hp < this.health.max;
  }
  override evadeStar(ctx: SimContext, star: StarThrow): StarEvasion | null {
    super.evadeStar(ctx, star); // (it tells him where the thrower is, and keeps him after one who throws at him)
    this.starFrom = { ...star.from };
    this.starFar = !star.near;
    if (!star.landed) this.useless++;
    return star.landed ? null : { kind: 'guard', time: STAR.evade };
  }
  /** NOBODY IS KILLED BY SHURIKENS ALONE (the user; the Mechanics Lead's limit, in the captain's strict form): one who backs away and throws just as his
   *  guard comes down would wear him down for nothing. LIEUTENANT.stars.most in a row, then only a cut of the player's sword that lands frees the next. */
  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const p = ctx.player;
    if (!p || hit.attackerId !== p.id || !underStarRule(this)) return this.takeHit(hit, ctx);
    if (hit.kind !== 'shuriken') {
      const r = this.takeHit(hit, ctx);
      if (r.applied && r.damage > 0 && SWORD.has(hit.kind) && !isThrownHit(hit)) this.starsTaken = this.useless = 0;
      return r;
    }
    if (this.health.hp >= this.health.max) this.starsTaken = 0; // (whole again: a new fight)
    const left = LIEUTENANT.stars.most - this.starsTaken;
    if ((left <= 1e-9 || this.lastUseless(ctx)) && this.alive()) return this.turnsStar(hit, ctx, p);
    const r = this.takeHit(hit.damage > left ? { ...hit, damage: left } : hit, ctx);
    if (r.applied) {
      this.starsTaken += r.damage;
      this.useless = 0;
    } else if (r.deflected && ++this.useless >= LIEUTENANT.stars.useless) return { ...r, swordOnly: true }; // (off his guard against the sword)
    return r;
  }
  /** A star over his limit: it glances off his guard, which is up toward the thrower from now on as after any other. */
  private turnsStar(hit: HitInfo, ctx: SimContext, p: Actor): HitResultEx {
    const at = (hit as MechanicsHitInfo).thrownFrom ?? { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z };
    const star: StarThrow = { from: { ...at }, fromYaw: yawToward(this.pos, at), near: Math.hypot(distXZ(at, this.pos), at.y - this.pos.y - 1) <= STAR.near, landed: false, hit: hit as MechanicsHitInfo };
    this.evadeStar(ctx, star);
    const g = this.starGuard!;
    g.until = ctx.time + STAR.guard;
    if (!super.starBusy(ctx)) g.last = { n: ++g.n, kind: 'guard', fromYaw: star.fromYaw, at: ctx.time, time: STAR.evade };
    return { applied: false, damage: 0, killed: false, deflected: true, swordOnly: true };
  }
  private takeHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const p = ctx.player;
    const his = !!p && hit.attackerId === p.id;
    // (he stands below a player his swing cannot reach, and is hit from up there: no more waiting whether he can climb it. Told by
    // the hit itself: a player who hops up, throws and drops is gone by the next step, and is met by the guard the next time)
    if (his && this.grounded && p.view().grounded && p.pos.y - this.pos.y > BANDIT_AI.swingDy && distXZ(this.pos, p.pos) <= LIEUTENANT.perch.stepNear && !this.walksInto(ctx, p.pos, BANDIT_AI.swingDy)) this.stepSpot = { at: { ...p.pos } };
    if (his && this.guardLevel() === 'deflect' && this.inFront(p.pos) && hit.kind !== 'assassination' && (hit.kind !== 'fire' || breaksGuard(hit))) {
      if (!breaksGuard(hit) || (this.siege && hit.kind === 'fire')) {
        this.squad?.wake();
        this.becomeAlert(ctx, 'hit', { ...p.pos });
        this.keepAfter(ctx, (hit as MechanicsHitInfo).thrownFrom); // LETS GO: a hit he turns keeps him after the player as one that lands does
        this.stats.bounces++;
        if (hit.kind !== 'shuriken') {
          this.bounced = this.bounced.filter((t) => ctx.time - t <= LIEUTENANT.guard.bounceWindow);
          this.bounced.push(ctx.time);
        }
        return { applied: false, damage: 0, killed: false, deflected: true };
      }
      this.stats.breaks++;
      this.lower(ctx);
      const r = super.receiveHit(hit, ctx);
      if (r.applied && !r.killed) {
        // (whatever broke it, he reels: a leg cut's fall is the one that takes him down instead)
        if (this.action !== 'down') this.setAction('stagger', LIEUTENANT.guard.stagger);
        this.broken = true;
        if (LIEUTENANT.answers) {
          this.answer = LIEUTENANT.answerWithin;
          if (this.stats.reaps === 0 || this.swings > 0) this.swings = 2; // the reaping swing, unless it was his last attack
        }
        return { ...r, staggered: true };
      }
      return r;
    }
    // nothing stops the reaping swing once its warning is up: the hit costs him health and no more
    if (this.reaping && (this.action === 'windup' || this.action === 'active') && this.alive() && hit.kind !== 'finisher') {
      const r = this.health.damage(hit.damage);
      if (r.killed) this.die(false, hit);
      else if (his && r.damage > 0) this.keepAfter(ctx, (hit as MechanicsHitInfo).thrownFrom); // LETS GO
      return { applied: true, damage: r.damage, killed: r.killed };
    }
    return super.receiveHit(hit, ctx);
  }
  override canBeAssassinatedBy(): boolean {
    return false;
  }
  override finishable(): boolean {
    return super.finishable() && this.health.hp <= this.health.max * LIEUTENANT.finishHpFrac;
  }

  // ---------------------------------------------------------------- update
  override update(ctx: SimContext): void {
    const reeling = this.action === 'stagger' || this.action === 'down' || this.action === 'getUp';
    this.heldHere(ctx);
    super.update(ctx);
    if (!reeling && this.answer > 0) this.answer = Math.max(0, this.answer - ctx.dt);
    if (this.squad && LEADER_OF_SQUAD.get(this.squad) !== this) LEADER_OF_SQUAD.set(this.squad, this);
    if (this.aware !== 'alert' || this.dead) this.siege = null;
    if (this.aware === 'unaware') {
      // (the fight is over, by the player's death too: nothing of it is remembered)
      this.stepSpot = this.thrownFromUp = null;
      this.useless = 0;
      this.leftBelow();
    }
    if (this.action !== 'none' || this.aware !== 'alert' || this.dead) this.lower(ctx);
    if (this.action !== 'stagger') this.broken = false;
    if (this.action !== 'windup' && this.action !== 'active' && this.action !== 'recover') this.reaping = false;
  }
  /** LETS GO (bandit.ts): all he holds against this player is dropped, so that a new fight opens like the first, and his men turn
   *  round with him. (`stats` are the bench's; `wayUp` is only the map.) */
  protected override onLetGo(ctx: SimContext): void {
    this.reaping = this.broken = this.opened = this.guardUp = false;
    this.swings = LIEUTENANT.opensWithReap ? 2 : 0;
    this.guardT = this.guardLen = 0;
    this.guardAgain = this.yieldUntil = this.runUntil = -Infinity;
    this.outT = 0;
    this.bounced = [];
    this.answer = 0;
    this.siege = null;
    this.siegeSeen = this.siegeAsk = this.wentAt = -Infinity;
    this.upT = this.belowY = 0;
    this.leftBelow();
    this.stepSpot = null;
    this.perchAsk.held = null;
    for (const m of this.squad!.members.values()) if (m instanceof BanditActor && m !== this) m.letGoWithLeader(ctx);
  }
  private menAlive(): boolean {
    for (const m of this.squad!.members.values()) if ((m as unknown) !== this && m.alive()) return true;
    return false;
  }

  protected override combat(ctx: SimContext): void {
    const G = LIEUTENANT.guard;
    const t = this.target(ctx);
    const level = !!t && this.grounded && Math.abs(t.at.y - this.pos.y) <= 1;
    const d = t ? distXZ(this.pos, t.at) : Infinity;
    if (!this.opened) {
      this.opened = true;
      if (LIEUTENANT.menFirst > 0) this.yieldUntil = Math.max(this.yieldUntil, ctx.time + LIEUTENANT.menFirst);
    }
    this.watchPerch(ctx, t);
    this.starWalk = false;
    if (this.siege) {
      this.holdPerch(ctx, this.siege);
      return;
    }
    // HIS ANSWER to a broken guard: the next attack, before any new guard
    if (this.answer > 0 && t && level && !this.guardUp) {
      this.wantYaw = yawToward(this.pos, t.at);
      if (this.attack(ctx, t.actor, t.at, d, false)) {
        this.answer = 0;
        return;
      }
      if (this.answer > 0 && d <= G.range) return;
    }
    if (this.starFar && onStarGuard(this.starGuard!, ctx.time) && this.action === 'none' && (!t || !level || d > G.range + 0.8)) {
      // on his way to the thrower as ever (his men too), but behind his guard, and never turned away from where the stars come from
      this.starWalk = this.guardUp = true;
      const [q, p] = [t?.at, this.starAt];
      this.starBack = !!q && !!p && (q.x - p.x) * (q.x - this.pos.x) + (q.z - p.z) * (q.z - this.pos.z) > 0.5 * ctx.dt * d;
      this.starAt = q ? { ...q } : null;
      this.guardT = 0;
      this.guardLen = G.min;
      this.bounced = [];
      super.combat(ctx);
      this.wantYaw = yawToward(this.pos, t?.at ?? this.starFrom!);
      return;
    }
    if (ctx.time < this.runUntil) {
      if (t && level) {
        this.wantYaw = yawToward(this.pos, t.at);
        // (not over a swing one of his men has begun: he comes on meanwhile)
        if (!this.mateStriking() && this.attack(ctx, t.actor, t.at, d, false)) this.runUntil = -Infinity;
        else this.moveTo(ctx, t.at, BANDIT.chaseSpeed, BANDIT_AI.engageDistance);
        return;
      }
      this.runUntil = -Infinity;
    }
    const theirs = !this.guardUp && ctx.time < this.yieldUntil && this.menAlive();
    if (!t || !level || d > (theirs ? LIEUTENANT.stepBack + 1 : G.range + (this.guardUp ? 0.8 : 0))) {
      this.lower(ctx);
      super.combat(ctx);
      return;
    }
    const face = yawToward(this.pos, t.at);
    // THEIR TURN: he falls back and leaves his men the player; one who stays on him meets the guard
    if (theirs && d > LIEUTENANT.crowd) {
      this.releaseMelee();
      if (d < LIEUTENANT.stepBack) {
        const l = Math.max(d, 1e-3);
        this.moveTo(ctx, { x: this.pos.x + ((this.pos.x - t.at.x) / l) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - t.at.z) / l) * 2 }, BANDIT.walkSpeed, 0.2);
      }
      this.wantYaw = face;
      return;
    }
    // (not over a swing one of his men has begun, be it in this very step: it finishes first — behind a raised guard nobody strikes)
    if (!this.guardUp && ctx.time >= this.guardAgain && !this.mateStriking()) {
      this.guardUp = true;
      this.guardT = 0;
      this.guardLen = this.rng.range(G.min, G.hold);
      this.bounced = [];
      this.stats.guards++;
    }
    if (!this.guardUp) {
      this.wantYaw = face; // (lowered for a moment: he stands and faces him)
      return;
    }
    this.guardT += ctx.dt;
    const drawn = this.bounced.length >= G.bounces;
    if ((drawn || this.guardT >= this.guardLen) && this.attack(ctx, t.actor, t.at, d, drawn)) {
      this.lower(ctx);
      return;
    }
    this.outT = d > BANDIT_AI.swingStart ? this.outT + ctx.dt : 0;
    if (LIEUTENANT.runIn.on && this.outT >= LIEUTENANT.runIn.after - 1e-9) {
      this.lower(ctx);
      this.outT = 0;
      this.runUntil = ctx.time + LIEUTENANT.runIn.most;
      this.wantYaw = face;
      return;
    }
    if (this.guardT >= G.max - 1e-9) {
      this.lower(ctx);
      this.wantYaw = face;
      return;
    }
    if (d > BANDIT_AI.engageDistance + 0.2) this.moveTo(ctx, t.at, G.walkIn, BANDIT_AI.engageDistance);
    this.wantYaw = face;
  }
  /** One attack out of the guard: `riposte` = the ordinary swing two bounces drew. */
  private attack(ctx: SimContext, foe: Actor, at: Vec3, d: number, riposte: boolean): boolean {
    if (this.evading()) return false; // (a star glances off him just now)
    this.rearmAt = -Infinity;
    // (no attack started that he knows cannot arrive: nothing solid between them, for either swing)
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, { x: at.x, y: at.y + 1, z: at.z })) return false;
    const due = this.swings > 0 && (this.swings >= 2 || d > BANDIT_AI.swingStart || this.rng.chance(LIEUTENANT.reapChance));
    const reap = due && (!riposte || LIEUTENANT.drawnAny);
    if (reap) {
      if (!this.canReach(ctx, foe, at, d) || !this.openStrike(ctx, at, LIEUTENANT.reap.telegraph, 'sweep')) return false;
      this.reaping = true;
      this.swings = 0;
      this.stats.reaps++;
      return true;
    }
    if (d > BANDIT_AI.swingStart || Math.abs(angleDiff(this.yaw, yawToward(this.pos, at))) > (BANDIT_AI.swingConeDeg * Math.PI) / 180) return false;
    if (!this.openStrike(ctx, at, BANDIT.swing.telegraph, 'slash')) return false;
    this.reaping = false;
    this.swings++;
    this.stats.swings++;
    return true;
  }
  /** Step and blade reach him, and there is footing for the step. */
  private canReach(ctx: SimContext, foe: Actor, at: Vec3, d: number): boolean {
    const L = LIEUTENANT.reap;
    const b = foe.bounds();
    if (d > L.step + L.radius + (b.max.x - b.min.x) / 2 - 0.3) return false;
    const s = Math.min(L.step, Math.max(0, d - BANDIT_AI.shuffleStop));
    const l = Math.max(d, 1e-3);
    return s < 1e-3 || this.supported(ctx, this.pos, this.pos.x + ((at.x - this.pos.x) / l) * s, this.pos.z + ((at.z - this.pos.z) / l) * s);
  }
  /** (bandit.ts would swing on its own as he walks in: his attacks only ever come out of the guard) */
  protected override startSwing(): boolean {
    return false;
  }

  protected override runAction(ctx: SimContext): void {
    const L = LIEUTENANT.reap;
    const was = this.action;
    if (!this.reaping || (was !== 'windup' && was !== 'active' && was !== 'recover')) {
      super.runAction(ctx);
      if (was === 'active' && this.action === 'recover') this.giveWay(ctx, BANDIT.swing.recover);
      if (was === 'recover' && this.action === 'none') this.cooldown = 0;
      return;
    }
    this.actionT += ctx.dt;
    const done = this.actionT >= this.actionLen - 1e-9;
    if (was === 'windup') {
      const t = this.target(ctx);
      const left = this.actionLen - this.actionT;
      this.wantYaw = this.yaw;
      if (t && left > L.lock) this.wantYaw = this.yaw + clamp(angleDiff(this.yaw, yawToward(this.pos, t.at)), -L.turnRate * ctx.dt, L.turnRate * ctx.dt);
      if (left <= L.stepTime && (!t || distXZ(this.pos, t.at) > BANDIT_AI.shuffleStop)) {
        const f = forwardFromYaw(this.yaw);
        this.wish = { x: (f.x * L.step) / L.stepTime, z: (f.z * L.step) / L.stepTime };
      }
      if (done) {
        this.attackYaw = this.yaw;
        this.setAction('active', L.active);
        this.strike(ctx, true);
      }
    } else if (was === 'active') {
      if (!done) this.strike(ctx, false);
      else {
        this.windupDone();
        this.mine()?.cancelSlash(this.id);
        this.releaseMelee();
        this.setAction('recover', L.recover);
        this.giveWay(ctx, L.recover);
      }
    } else if (done) {
      this.endAction();
      this.cooldown = 0;
    }
  }
  private giveWay(ctx: SimContext, recover: number): void {
    this.yieldUntil = ctx.time + recover + (this.menAlive() ? LIEUTENANT.yieldMen : LIEUTENANT.yieldAlone);
    this.guardAgain = ctx.time + recover + (this.menAlive() ? 0 : LIEUTENANT.yieldAlone);
  }
  override committedSwing(): boolean {
    return this.reaping ? this.action === 'windup' || this.action === 'active' : super.committedSwing();
  }
  protected override cutTilt(): number {
    return this.reaping ? 0 : super.cutTilt();
  }
  override wedge(): Wedge {
    if (!this.reaping) return { ...super.wedge(), radius: LIEUTENANT.swingRadius };
    const L = LIEUTENANT.reap;
    const c = { x: this.pos.x, y: this.pos.y + 1, z: this.pos.z };
    return { ...facingWedge(c, this.action === 'active' ? this.attackYaw : this.yaw, L.radius, L.arcDeg, 0), yMin: this.pos.y + L.low, yMax: this.pos.y + L.high };
  }

  override view(): CharacterView {
    const v = super.view();
    return {
      ...v,
      ninjaClass: 'lieutenant',
      // which swing is running, through its warning, cut and recovery: 0 the ordinary one, 1 the reaping swing
      comboIndex: this.reaping ? 1 : 0,
      ...(this.reaping && this.action === 'windup' ? { telegraph: 'sweep' as const } : {}),
      guard: this.guardLevel(),
      guardArcDeg: LIEUTENANT.guard.arcDeg,
      guardBroken: this.guardBroken(),
    };
  }
}

/** EnemyFactory for `class: 'lieutenant'` ninja spawns. */
export const createLieutenant = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): LieutenantActor => new LieutenantActor(spawn, deps);
export const isLieutenant = (a: Actor): a is LieutenantActor => a instanceof LieutenantActor;
