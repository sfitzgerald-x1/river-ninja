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
//   A PLAYER ABOVE HIM he goes to by his men's ways and with their maps (bandit.ts takeWayUp), guard down, up banks, stairs and along a raised walk.
//   A PLAYER ON A PERCH, where those maps know no way or his legs have given it up: his guard stays up toward him for as long as it lasts, his men line up behind him or
//                      behind something solid a few steps away, and nothing begins until the player has landed.
//   A PLAYER WHO HANGS from an edge (bandit.ts hangsNow) is on no perch: he strikes him with each swing that would touch him. Where
//                      only his men's blows reach, he steps aside; above everybody's reach he goes to the ground below him or up to the edge by a way, else his guard.
//   THE PLAYER IN BERSERK (shared/berserkRespect.ts): he begins nothing and gives ground, guard down; once it has cost him more
//                      than half his health he leaps away and keeps his distance until it ends. With no way left: his guard.
//
// FOR LEVEL AUTHORS (the Mechanics Lead's rules):
//   - placed with two ordinary bandits of his own group, and never with the Bandit King's group id: the King's rules for his
//     henchmen and the lieutenant's for his men do not go together;
//   - no place within 26 m of his ground that a player can stand on and he cannot walk to (a shuriken finds its target up to
//     24 m away, COMBAT.throwAutoRange; it flies on farther, with nobody aimed at);
//   - a stair is a way up for him where it is one for his men (groundPath.ts GRID.stairRise; a slope: GRID.maxRise, 0.9 m between cells 1.5 m
//     apart, about 31 degrees), with room for his 1.90 m; at any other he holds his guard at its foot;
//   - with a border (EnemySpawn.letGo) a way that leaves it is none for him;
//   - no wall within a step of where his men line up, 1.5 m behind him, seen from any height a player can stand on: in 20
//     one-minute stands a man lost up to 32 health there, elsewhere at most 24;
//   - 1.90 m of headroom wherever he is to walk.
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type Actor, type CharacterView, type EnemySpawn, type HitInfo, type Level, type SimContext } from '../../core/contract';
import { angleDiff, clamp, dist3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { groundTopY, JUMP_CLEARANCE, type SteerResult } from '../enemies/steer';

import { heldGround } from '../shared/battle';
import { BERSERK_RESPECT, BerserkRespect, inBerserk } from '../shared/berserkRespect';
import { Health, isThrownHit, scaledHp, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import type { EnemyDeps } from '../shared/enemy';
import { boxInWedge, clearPath, facingWedge, type Wedge } from '../shared/hitbox';
import { applyGravity } from '../shared/kinematics';
import { BACKSTAB_DAMAGE, isBackstabHit, isStealthAttempt } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { onStarGuard, SWORD, underStarRule, type StarEvasion, type StarThrow } from '../shared/starGuard';
import { BANDIT, BANDIT_KING, MOVE, NINJA, STAR } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { GRID, GroundPlanner, isPartial, PENDING } from './groundPath';
import { BANDIT_AI, BanditActor, LEADER_OF_SQUAD, R, type SquadLeader } from './bandit';
import { hazardFor, KING_OF_SQUAD, standable, supportedAt, waterAtNear } from './common';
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
    askNear: 1, // m from where he asked last: right below the player he asks again
    stepKeep: 3, // m round that place in which it stays so: up there again, the guard is up at once…
    stepLose: 3.5, // …and, once it is up, stays up this far from it
    gain: 0.5, // m nearer to the player than ever in this try: that is headway, less is not
    stepDrop: 0.8, // m: a player no higher than this, once he walks on, is within his swing again (it goes up at BANDIT_AI.swingDy)
    noBlow: 3, // s close below him where a way has brought him, no nearer and without a blow: his legs do not make the rest of it
    wayOver: 1, // …and so long once that way is over
    wayEnds: 2, // …or that way has been over so often by its height alone, he no nearer to him
    hop: 1.5, // s up there without standing (a jump is no perch, a wall he hangs on is)
  },
  /** A PLAYER WHO HANGS from an edge. */
  hang: {
    margin: 0.1, // m: a blow counts as reaching him only if it still would with him this much higher
    hair: 0.001, // m of that for rounding: his feet at 1.6 m and the blow's 1.7 m are such a pair
    aside: 3, // s he stays out of the way once his own blow has turned out not to reach
    rings: [1, 1.4, 0.6], // m round him, where the floor he hangs from is looked for…
    floorLow: 1.2, // m over his feet, at least…
    floorHigh: 2.3, // …and at most (his hands are about 1.8 up)
  },
  /** THE PLAYER IN BERSERK. How fast he gives ground, how far he keeps and how long he may be out of the picture are everybody's: BERSERK_RESPECT. */
  berserk: {
    calm: 0.5, // s after it has ended before he begins an attack: the player sees that it is over
    ask: 0.25, // s from one look round for a way to the next: it is the dear part
    keepWay: 0.5, // s he holds to a way he has chosen, unless it is blocked: he does not dither
    look: 6, // m he looks along each way
    stride: 0.35, // m between two looks at the ground on it: half his body
    ahead: 0.5, // m of it looked at again on every step: he stops from 5 m/s in 0.3
    straight: 0.1, // m of free ground that one turn of 22.5 degrees off the straight way back must be worth
    gain: 0.5, // m farther from the player a way must bring him, or it is none
    leaps: [6.7, 4.5], // m, a leap's two lengths (at most 7, and he may come down a step late)
    leapSpeed: 11, // m/s over the ground at most
    leapGain: 2.5, // m farther from the player a leap must bring him, or it is none
    leapOn: 5, // m of free ground that must lead on from where he lands: he does not leap into a dead end while there is another way
    leapFrom: 7, // m: a player nearer than this makes him leap…
    onGround: 0.5, // s on his feet between two leaps (at least 0.45): there he can be caught
    rise: 1, // m a leap may end higher or lower
    fall: 4, // m of drop the motor lets pass in the air: the top of his leap (2), `rise`, and a slope under it
    post: 20, // m from his post at most, for one without a border (`letGo`)
    margin: 0.3, // m he stays inside his border
    others: 24, // m from the post of a living enemy of another group: the player's Berserk is not to be led to them
    chest: 1.2, // m over his feet: the point the player must see
    eyes: 0.15, // m under the top of the player's head
    hidden: 0.2, // s out of the picture after which he comes back into it (BERSERK_RESPECT.unseen is the most)
    dark: 1.5, // m of a way that may lie out of the picture, a trunk's width and more, if he is seen again behind it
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
/** The ways off from the player, in turns of 22.5 degrees from the straight way back; all the ways round. */
const TURN = Math.PI / 8;
const BACK = [0, 1, -1, 2, -2, 3, -3, 4, -4] as const;
const ROUND = [...BACK, 5, -5, 6, -6, 7, -7, 8] as const;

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
  override readonly health: Health;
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
  /** THE END OF A WAY that is none for his legs (a bank too steep between two points of the maps: he got 0.4 m up it, within his swing's height and 2 m short of
   *  the player, and neither struck nor guarded). `to`: the place it led to; `near`: the nearest he has come; `t`: s since; `ends`: how often since then a way
   *  was over by its height alone, he within his swing's height and still away from the player (`on`: he had one a step ago;
   *  `began`: how far off he was at its start). */
  private wayEnd: { to: Vec3; near: number; t: number; ends: number; on: boolean; began: number } | null = null;
  /** …and the place given up for it, until the player has left it. */
  private spent: Vec3 | null = null;
  /** s the player has been up there without standing. */
  private aloftT = 0;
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
  /** THE PLAYER IN BERSERK: what he does about it now, and what it has cost him. */
  private readonly respect: BerserkRespect;
  /** No attack begins before this. */
  private calmUntil = -Infinity;
  /** The way he gives ground along (unit), since when; when he may look round again; the posts of others near by, as of the last look. */
  private giveDir: { x: number; z: number } | null = null;
  private giveAt = -Infinity;
  private lookAt = -Infinity;
  private others: Vec3[] = [];
  /** The way he has taken is one back into the picture. */
  private giveSeen = false;
  /** His last look found neither a way nor a leap. */
  private cornered = false;
  /** Nearer than `leapFrom`, and not yet BERSERK_RESPECT.keep away again. */
  private breaksAway = false;
  /** The leap he is in: its speed over the ground, m/s. */
  private leap: { x: number; z: number } | null = null;
  /** He has torn himself out of a stagger in this Berserk. */
  private torn = false;
  /** When he was last in the air. */
  private airAt = -Infinity;
  /** Where he last took the player to be; s out of the player's picture, and where he was last in it. */
  private shunAt: Vec3 | null = null;
  private hiddenT = 0;
  private seenAt: Vec3 | null = null;
  /** IN A BATTLE (Level.battles) he may have to wait for his turn: is the reaping swing next (drawn once, null: not yet), and is he due? */
  private choice: boolean | null = null;
  private asking = false;
  /** A PLAYER WHO HANGS: until then he stays aside. */
  private asideUntil = -Infinity;
  /** Above everybody's reach: where he hung when it was looked at, the floor he hangs from (null: none, or no way there), and s spent up there in vain. */
  private hangsFrom: { at: Vec3; top: Vec3 | null; t: number } | null = null;
  /** Bench counters. */
  readonly stats = { guards: 0, breaks: 0, bounces: 0, reaps: 0, swings: 0, sieges: 0 };

  constructor(spawn: EnemySpawn, deps: EnemyDeps) {
    super(spawn, deps);
    this.health = new Health(scaledHp(LIEUTENANT.hp, spawn)); // (EnemySpawn.hpMul, like the other leaders)
    this.respect = new BerserkRespect(this.health.max, 'lieutenant');
  }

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
    if (!from || this.deaf(ctx)) return;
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
  /** By his men's ways, up to the player and along to him; not in a Bandit King's squad, where he has only his own planner (noWayTo). */
  protected override walksWays(): boolean {
    return !KING_OF_SQUAD.has(this.squad!);
  }
  /** Above his swing, though less than BANDIT_AI.overhead up, and he stands below that place, or has stood there in vain: he asks for a way there too, or he
   *  would neither walk nor guard. (From the moment he stands there: put only after perch.stepWait, the question's time came on top of that wait.) */
  protected override outOfSwing(at: Readonly<Vec3>, dy: number): boolean {
    return dy > BANDIT_AI.swingDy && (this.isBy(this.stepSpot?.at, at) || this.isBy(this.belowAt, at));
  }
  private isBy(p: Readonly<Vec3> | null | undefined, at: Readonly<Vec3>): boolean {
    return !!p && distXZ(p, at) <= LIEUTENANT.perch.stepKeep;
  }
  /** A way the early question has found, kept and not walked. */
  private held: object | null = null;
  /** THE EARLY QUESTION ONLY PREPARES THE ANSWER. Till he has stood there in vain he goes on by himself, as ever: half-way up a bank already, a way led him back
   *  down to a worse place (1.3 m, 53 degrees: 17 blows instead of 39). Then the way is asked for from where he stands. */
  protected override follows(at: Readonly<Vec3>, dy: number): boolean {
    if (!this.way) {
      this.held = null;
      return true;
    }
    const early = dy > BANDIT_AI.swingDy && dy <= BANDIT_AI.overhead && !this.onSolid && !this.isBy(this.stepSpot?.at, at) && this.isBy(this.belowAt, at);
    if (early && (this.held || !this.walked)) {
      this.held = this.way;
      return false;
    }
    if (this.held) {
      this.held = null;
      this.dropWay();
      return false;
    }
    this.walked = true;
    return true;
  }
  /** Has he walked a way since he last had none? */
  private walked = false;
  protected override dropWay(): void {
    super.dropWay();
    this.held = null;
    this.walked = false;
  }
  protected override wayTo(at: Readonly<Vec3>): 'way' | 'none' | 'open' {
    return this.held && this.held === this.way ? 'open' : super.wayTo(at);
  }
  /** What his own legs have given up stays given up as long as his guard stays up for it: a new try at wayMoved, and it would come down before. */
  protected override leftPlace(at: Readonly<Vec3>, no: { readonly at: Vec3; readonly from: Vec3 | null }): boolean {
    if (!no.from) return dist3(at, no.at) > LIEUTENANT.perch.stepLose;
    // (right below him a no from farther off counts no more: from 3.4 m away there was none, from the bank's foot there was)
    return super.leftPlace(at, no) || (!this.siege && distXZ(this.pos, at) <= BANDIT_AI.engageDistance + 0.3 && distXZ(this.pos, no.from) > LIEUTENANT.perch.askNear);
  }
  /** A way that leaves his own ground is none: his border, or in its place the ground of his battle (`barred`, everybody's). Nor is one through water
   *  his legs refuse. */
  protected override offLimits(ctx: SimContext, q: Readonly<Vec3>, from: Readonly<Vec3>): boolean {
    if (super.offLimits(ctx, q, from) || this.wetLeg(ctx, from, q)) return true;
    if (!this.letGo || (this.squad!.turn && heldGround(ctx.physics, this) !== null)) return false;
    return distXZ(q, this.postOf()) > this.letGo.post;
  }
  /** Does a zone that no enemy steps into lie across this leg? The maps look at their points only, 1.5 m apart: a strip of deep water 1 m wide lay between two of
   *  them, and he stood open before it until he had given that way up. */
  private wetLeg(ctx: SimContext, a: Readonly<Vec3>, b: Readonly<Vec3>): boolean {
    const near = ctx.physics.level.zones.some(({ kind, box: { min, max } }) =>
      (kind === 'deepWater' || kind === 'killVolume') && Math.min(a.x, b.x) <= max.x && Math.max(a.x, b.x) >= min.x && Math.min(a.z, b.z) <= max.z && Math.max(a.z, b.z) >= min.z);
    if (!near) return false;
    const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.25));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
      const y = ctx.physics.groundHeight(x, z, Math.max(a.y, b.y) + 0.05).y;
      if (hazardFor(ctx.physics, { x, y, z }, 0.05, this.stand)) return true;
    }
    return false;
  }
  /** Is there no way to walk to `at`? (null: not known yet) His legs and his guard go by ONE answer, what takeWayUp has found out (wayTo).
   *  In a Bandit King's squad, where he walks no ways, by a planner of his own: asked from up there DOWN to him, with drops no deeper than the
   *  rises a body walks and `backwards` (the last argument): a way down that he can walk up, and a perch's few cells are searched at once where his whole ground is not. */
  private noWayTo(ctx: SimContext, at: Vec3): boolean | null {
    if (this.walksWays()) {
      if (this.spent) return true;
      const known = this.wayTo(at);
      return known === 'open' ? null : known === 'none';
    }
    this.wayUp ??= wayPlanner(new GroundPlanner(ctx.physics, R, this.stand, GRID.maxRise, Infinity, GRID.deckAbove, false, 1, true));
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
    // (he would halt beyond the open act's arena: he does not get there)
    if (far > 0 && this.leavesArena(ctx, this.pos.x + ux * far, this.pos.z + uz * far)) return false;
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
    if (this.hangsLow(ctx, t)) {
      // (he hangs: no perch, and no place is marked for one)
      if (this.siege) {
        this.siege = null;
        this.lower(ctx);
      }
      this.upT = this.aloftT = 0;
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
    if (this.walksWays() && this.fallsShort(ctx, t.at, off, dy)) stepUp = true;
    const up = dy > BANDIT_AI.overhead || stepUp;
    const stands = t.actor.view().grounded;
    const own = !this.walksWays(); // (a man of a Bandit King's: all of it by his own planner, a step up without asking)
    this.upT = up ? this.upT + ctx.dt : 0;
    this.aloftT = up && !stands ? this.aloftT + ctx.dt : 0;
    if (!up && !this.siege) return;
    if (this.siege) {
      this.siegeSeen = ctx.time;
      this.siege = { ...t.at };
      if (!up && stands) this.siege = null;
      else if (own && up && !stepUp && stands && ctx.time >= this.siegeAsk) { // (else combat() asks, on every step)
        const none = this.noWayTo(ctx, t.at);
        if (none !== null) this.siegeAsk = ctx.time + 2;
        if (none === false) this.siege = null;
      }
      return;
    }
    if ((!stands && this.upT < LIEUTENANT.perch.hop) || (own && !stepUp && ctx.time < this.siegeAsk)) return;
    let none = (own && stepUp) || this.noWayTo(ctx, t.at);
    // (on a wall he hangs on nobody is ever asked for a way: nobody can stand there)
    if (none === null && !own && this.aloftT >= LIEUTENANT.perch.hop) none = true;
    if (none === null) return;
    this.siegeAsk = ctx.time + 1;
    if (!none) return;
    if (!own && stepUp) this.upT = ctx.dt; // (he holds his place from now on, not since the question was put)
    this.siege = { ...t.at };
    this.siegeSeen = ctx.time;
    this.stats.sieges++;
  }

  // ---------------------------------------------------------------- a player who hangs from an edge
  /** He hangs, about where this one takes him to be, no higher than a bandit's blow reaches. (Never in a Bandit King's squad.) */
  private hangsLow(ctx: SimContext, t: { actor: Actor; at: Vec3 }): boolean {
    return this.hung && this.walksWays() && distXZ(t.actor.pos, t.at) <= BANDIT_AI.holdMoved && t.at.y - this.pos.y <= BANDIT_AI.overhead + BANDIT_AI.dangleSlack;
  }
  /** Would this very swing, begun with his feet at `from`, touch him as he hangs, and `margin` higher too, with nothing solid between? */
  private touchesHung(ctx: SimContext, t: { actor: Actor; at: Vec3 }, reap: boolean, from: Readonly<Vec3> = this.pos): boolean {
    if (!this.hung || !this.grounded || !(this.seen || this.heard)) return false;
    const c = this.cutOf(reap);
    const dy = from.y - this.pos.y;
    const w: Wedge = {
      ...c,
      center: { x: c.center.x + from.x - this.pos.x, y: c.center.y + dy, z: c.center.z + from.z - this.pos.z },
      dir: forwardFromYaw(yawToward(from, t.at)),
      yMin: c.yMin! + dy,
      yMax: c.yMax! + dy,
    };
    const b = t.actor.bounds();
    const up = LIEUTENANT.hang.margin - LIEUTENANT.hang.hair;
    const higher = { min: { ...b.min, y: b.min.y + up }, max: { ...b.max, y: b.max.y + up } };
    return boxInWedge(b, w) && boxInWedge(higher, w) && clearPath(ctx, w.center, b) && clearPath(ctx, w.center, higher);
  }
  /** (the bandits' question, for his own blow: where it reaches, he needs no way) */
  protected override reachesHung(ctx: SimContext, t: { actor: Actor; at: Vec3 }): boolean {
    return this.walksWays() ? this.touchesHung(ctx, t, false) : super.reachesHung(ctx, t);
  }
  /** What he does near one who hangs. 'strike': his ordinary swing reaches from here, or from where he halts to fight; 'aside': only his men's does;
   *  null: neither, or he does not hang, and all is as with any other player. */
  private meetsHung(ctx: SimContext, t: { actor: Actor; at: Vec3 }, d: number): 'strike' | 'aside' | null {
    if (!this.hung || !this.grounded || !this.walksWays() || d > LIEUTENANT.stepBack + 1) return null;
    if (this.touchesHung(ctx, t, false)) return 'strike';
    if (d > BANDIT_AI.engageDistance) {
      const k = BANDIT_AI.engageDistance / d;
      const x = t.at.x + (this.pos.x - t.at.x) * k;
      const z = t.at.z + (this.pos.z - t.at.z) * k;
      const q = { x, y: groundTopY(ctx.physics, x, z, this.pos.y + MOVE.stepHeight + 0.05), z };
      // (a wall between him and that place: he has to go round it first)
      if (!this.leavesArena(ctx, x, z, q.y) && ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, { x, y: q.y + 1, z }) && this.touchesHung(ctx, t, false, q)) return 'strike';
    }
    if (t.at.y - this.pos.y <= BANDIT_AI.swingDy || !this.hangsLow(ctx, t) || this.wayTo(t.at) === 'way' || !this.menAlive()) return null;
    // (too high for him; or he stands right there, and something is between them)
    const high = t.at.y + LIEUTENANT.hang.margin - LIEUTENANT.hang.hair > this.cutOf(false).yMax!;
    if (high || ((this.seen || this.heard) && d <= BANDIT_AI.engageDistance + 0.3)) this.asideUntil = ctx.time + LIEUTENANT.hang.aside;
    return ctx.time < this.asideUntil ? 'aside' : null;
  }
  /** Out of his men's way: back and to the side they are not on, guard down. */
  private stepsAside(ctx: SimContext, at: Readonly<Vec3>, d: number): void {
    this.lower(ctx);
    this.releaseMelee();
    this.outT = 0;
    this.runUntil = -Infinity;
    if (d < LIEUTENANT.stepBack) {
      const l = Math.max(d, 1e-3);
      const bx = (this.pos.x - at.x) / l;
      const bz = (this.pos.z - at.z) / l;
      let men = 0;
      for (const m of this.squad!.members.values()) if ((m as unknown) !== this && m instanceof BanditActor && m.alive()) men += (m.pos.x - this.pos.x) * bz - (m.pos.z - this.pos.z) * bx;
      const s = men > 0 ? -1 : 1;
      const to = (side: number): Vec3 => ({ x: this.pos.x + (bx + bz * side) * 1.5, y: this.pos.y, z: this.pos.z + (bz - bx * side) * 1.5 });
      const q = to(s);
      // (not over the arena's line: then to their side)
      this.moveTo(ctx, this.leavesArena(ctx, q.x, q.z) ? to(-s) : q, BANDIT.walkSpeed, 0.2);
    }
    this.wantYaw = yawToward(this.pos, at);
  }
  /** ABOVE EVERYBODY'S REACH: first the ground below him, as for the bandits; once he stands there, or no way leads there, the floor he hangs from, if there
   *  is a way to it. He keeps to that until the player has left the place, or he would turn round half-way up the stair. */
  protected override underHang(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): Vec3 | null {
    if (!this.hung) this.hangsFrom = null;
    const under = super.underHang(ctx, t);
    if (!under || !this.walksWays()) return under;
    const p = ctx.player!.pos;
    if (this.hangsFrom && dist3(this.hangsFrom.at, p) > LIEUTENANT.perch.stepLose) this.hangsFrom = null;
    if (!this.hangsFrom) {
      if (p.y - under.y <= BANDIT_AI.overhead + BANDIT_AI.dangleSlack) return under;
      if (Math.abs(under.y - this.pos.y) > BANDIT_AI.swingDy && this.wayTo(under) !== 'none') return under;
      this.hangsFrom = { at: { ...p }, top: this.floorOver(ctx, p), t: 0 };
    }
    const h = this.hangsFrom;
    // (up there, right over him, and his blow does not reach down to him: then it is no place for him either)
    if (h.top && t && this.grounded && Math.abs(this.pos.y - h.top.y) <= MOVE.stepHeight && distXZ(this.pos, p) <= BANDIT_AI.engageDistance + 0.3 && !this.reachesHung(ctx, t)) {
      h.t += ctx.dt;
      if (h.t >= LIEUTENANT.perch.stepWait) h.top = null;
    }
    return h.top ?? under;
  }
  /** The floor he hangs from: a place to stand about as high as his hands, first in the direction he faces. */
  private floorOver(ctx: SimContext, p: Readonly<Vec3>): Vec3 | null {
    const H = LIEUTENANT.hang;
    const yaw = ctx.player!.view().yaw;
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6])
      for (const r of H.rings) {
        const x = p.x + Math.sin(yaw + (k * Math.PI) / 6) * r;
        const z = p.z + Math.cos(yaw + (k * Math.PI) / 6) * r;
        const y = ctx.physics.groundHeight(x, z, p.y + H.floorHigh).y;
        if (y < p.y + H.floorLow) continue;
        const q = standable(ctx.physics, x, z, y, R, this.stand);
        // (standable looks a little higher than it is asked: that would be another floor)
        if (q && Math.abs(q.y - y) < 0.01 && !this.barred(x, z) && !this.leavesArena(ctx, x, z, q.y)) return q;
      }
    return null;
  }
  protected override refuseWay(at: Readonly<Vec3>, gen: number, from: Vec3 | null, high: boolean): void {
    super.refuseWay(at, gen, from, high);
    const h = this.hangsFrom;
    if (h?.top && dist3(at, h.top) < 0.1) h.top = null;
  }

  /** Has a way brought him close below the player and no farther? Only on open ground: on a stair his men may be before him. */
  private fallsShort(ctx: SimContext, at: Readonly<Vec3>, off: number, dy: number): boolean {
    const S = LIEUTENANT.perch;
    if (this.spent && distXZ(this.spent, at) > S.stepLose) this.spent = null;
    if (this.spent) return dy > MOVE.stepHeight;
    if (this.wayEnd && distXZ(this.wayEnd.to, at) > S.stepLose) this.wayEnd = null;
    // (…or he has stood there in vain and got up a little by himself: level with the player, too far to strike, and no nearer)
    if (this.wayTo(at) === 'way' || (this.isBy(this.stepSpot?.at, at) && dy <= BANDIT_AI.swingDy)) this.wayEnd ??= { to: { ...at }, near: Infinity, t: 0, ends: 0, on: false, began: off };
    const e = this.wayEnd, on = this.wayTo(at) === 'way';
    if (!e) return false;
    if (this.action === 'windup' || off <= BANDIT_AI.swingStart || off < e.near - S.gain) {
      e.near = Math.min(e.near, off);
      e.t = e.ends = 0;
    } else if (this.grounded && !this.onSolid && dy > MOVE.stepHeight) {
      if (off <= S.stepNear) e.t += ctx.dt;
      // (0.4 m up a bank of 53 degrees, 7 m beside the player: over, back along its foot, the same way again, and so for good)
      if (e.on && !on && dy <= BANDIT_AI.swingDy) e.ends += e.began <= S.stepNear && e.began - off < S.gain ? S.wayEnds : 1; // (from right below him: once is enough)
    }
    if (on && !e.on) e.began = off;
    e.on = on;
    // (his way is over, and he is still no nearer: that is known sooner than on one he still walks, where a man of his may be before him)
    if (e.ends < S.wayEnds && e.t < (on ? S.noBlow : S.wayOver)) return false;
    this.spent = { ...at };
    this.wayEnd = null;
    this.dropWay();
    return true;
  }
  protected override moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    if (ctx.player && distXZ(goal, ctx.player.pos) < 0.5) this.wentAt = ctx.time;
    return super.moveTo(ctx, goal, this.starPace(ctx, speed), arrive);
  }
  /** No faster than that behind his guard against stars. (In water he is slowed already, and by no more than that.) */
  private starPace(ctx: SimContext, speed: number): number {
    return this.starWalk && !this.sentOff() && wadeSpeed(ctx.physics, this.pos) === 1 ? Math.min(speed, this.starBack ? LIEUTENANT.stars.walkBack : LIEUTENANT.stars.walkIn) : speed;
  }
  /** (along a way he walks without moveTo) */
  protected override pace(ctx: SimContext, speed: number): number {
    return super.pace(ctx, this.starPace(ctx, speed));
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
  /** Beyond the arena there is no perch and no guard: he runs back in. */
  protected override turnsBack(ctx: SimContext): void {
    this.siege = null;
    this.starWalk = false;
    this.leap = null;
    this.lower(ctx);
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
    return this.starsSpent() || super.starBusy(ctx) || (this.guardLevel() === 'deflect' && !this.starWalk);
  }
  /** Stars in a row that did nothing to him. */
  private useless = 0;
  /** (told by deliverHit after each of them, whatever turned it: it changes nothing but the hint) */
  starWasted(): boolean {
    return ++this.useless >= LIEUTENANT.stars.useless;
  }
  private starsSpent(): boolean {
    return this.starsTaken >= LIEUTENANT.stars.most - 1e-9 && this.health.hp < this.health.max;
  }
  override evadeStar(ctx: SimContext, star: StarThrow): StarEvasion | null {
    super.evadeStar(ctx, star); // (it tells him where the thrower is, and keeps him after one who throws at him)
    if (!this.deaf(ctx)) {
      this.starFrom = { ...star.from };
      this.starFar = !star.near;
    }
    return star.landed ? null : { kind: 'guard', time: STAR.evade };
  }
  /** NOBODY IS KILLED BY SHURIKENS ALONE (the user; the Mechanics Lead's limit, in the captain's strict form): one who backs away and throws just as his
   *  guard comes down would wear him down for nothing. LIEUTENANT.stars.most in a row, then only a cut of the player's sword that lands frees the next. */
  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    // BACKSTAB (the user: sneaking up on him "does 3x a normal attack's damage"): a light blow into his back staggers him as a heavy one does; a
    // drop onto him unaware does no less than that. (asked first: what follows wakes him)
    if (this.alive()) {
      if (isBackstabHit(ctx, this, hit)) hit = { ...hit, damage: BACKSTAB_DAMAGE, heavy: true };
      else if (hit.kind === 'drop' && hit.heavy && isStealthAttempt(ctx, this, hit)) hit = { ...hit, damage: Math.max(hit.damage, BACKSTAB_DAMAGE) }; // (heavy: the blow under the blade, not its shockwave)
    }
    const before = this.health.hp;
    const r = this.starLimit(hit, ctx);
    this.respect.took(before - this.health.hp); // (measured here, once: he loses health in more than one place)
    return r;
  }
  private starLimit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const p = ctx.player;
    if (!p || hit.attackerId !== p.id || !underStarRule(this)) return this.takeHit(hit, ctx);
    if (hit.kind !== 'shuriken') {
      const r = this.takeHit(hit, ctx);
      if (r.applied && r.damage > 0 && SWORD.has(hit.kind) && !isThrownHit(hit)) this.starsTaken = this.useless = 0;
      return r;
    }
    if (this.health.hp >= this.health.max) this.starsTaken = 0; // (whole again: a new fight)
    const left = LIEUTENANT.stars.most - this.starsTaken;
    if (left <= 1e-9 && this.alive()) return this.overLimit(hit, ctx, p);
    const r = this.takeHit(hit.damage > left ? { ...hit, damage: left } : hit, ctx);
    if (r.applied) {
      this.starsTaken += r.damage;
      this.useless = 0;
    }
    return r;
  }
  /** A star over his limit: it glances off his guard, which is up toward the thrower from now on as after any other. */
  private overLimit(hit: HitInfo, ctx: SimContext, p: Actor): HitResultEx {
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
    if (his && !this.deaf(ctx) && this.grounded && p.view().grounded && p.pos.y - this.pos.y > BANDIT_AI.swingDy && distXZ(this.pos, p.pos) <= LIEUTENANT.perch.stepNear && !this.walksInto(ctx, p.pos, BANDIT_AI.swingDy)) this.stepSpot = { at: { ...p.pos } };
    if (his && this.guardLevel() === 'deflect' && this.inFront(p.pos) && hit.kind !== 'assassination' && (hit.kind !== 'fire' || breaksGuard(hit))) {
      if (!breaksGuard(hit) || (this.siege && hit.kind === 'fire')) {
        this.squad?.wake();
        if (!this.sentOff()) this.becomeAlert(ctx, 'hit', this.apart(ctx, p) ? null : { ...p.pos });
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
          this.choice = null;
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
    const was = this.respect.state();
    const rages = inBerserk(ctx.player);
    if (this.respect.step(rages, this.aware === 'alert' && this.alive()) === 'none' && was !== 'none') {
      this.forgetBerserk();
      if (!rages) this.calmUntil = ctx.time + LIEUTENANT.berserk.calm;
    }
    // BREAKING AWAY tears him out of the stagger he is in, once in a Berserk (cut after cut lands before he is up), and he may leap at once
    if (this.respect.state() === 'away' && !this.torn && this.grounded && this.alive() && (this.action === 'stagger' || this.action === 'hurt')) {
      this.torn = true;
      this.endAction();
      this.pushing = false;
      this.airAt = this.lookAt = -Infinity;
      this.vel.x = this.vel.y = this.vel.z = 0; // (a jump takes off only from rest)
    }
    super.update(ctx);
    if (!this.grounded) this.airAt = ctx.time;
    if (this.action !== 'none') this.leap = null; // (struck in the air: the blow carries him now)
    if (!reeling && this.answer > 0) this.answer = Math.max(0, this.answer - ctx.dt);
    if (this.squad && LEADER_OF_SQUAD.get(this.squad) !== this) LEADER_OF_SQUAD.set(this.squad, this);
    if (this.aware !== 'alert' || this.dead || this.keeps) this.siege = null;
    if (this.aware === 'unaware') {
      // (the fight is over, by the player's death too: nothing of it is remembered)
      this.forgetChoice();
      this.stepSpot = this.thrownFromUp = null;
      this.useless = 0;
      this.leftBelow();
      this.forgetBerserk();
      this.leap = null;
      this.calmUntil = -Infinity;
    }
    if (this.action !== 'none' || this.aware !== 'alert' || this.dead) this.lower(ctx);
    if (this.action !== 'stagger') this.broken = false;
    if (this.action !== 'windup' && this.action !== 'active' && this.action !== 'recover') this.reaping = false;
  }
  // ---------------------------------------------------------------- a battle (bandit.ts; shared/turn.ts)
  private forgetChoice(): void {
    this.choice = null;
    this.asking = false;
  }
  /** While the player's Berserk holds him off, and until he begins again after it, he asks for no place, and gives back what he has. */
  protected override wantsPlace(ctx: SimContext): boolean {
    return this.respect.state() === 'none' && ctx.time >= this.calmUntil - 1e-9;
  }
  protected override owes(): boolean {
    return this.answer > 0;
  }
  protected override cutTime(kind: 'slash' | 'sweep'): number {
    return kind === 'sweep' ? LIEUTENANT.reap.active : super.cutTime(kind);
  }
  override callOff(ctx: SimContext): void {
    super.callOff(ctx);
    if (this.action === 'none') this.reaping = false;
  }
  /** LETS GO (bandit.ts): all he holds against this player is dropped, so that a new fight opens like the first, and his men turn
   *  round with him. (`stats` are the bench's; `wayUp` is only the map.) */
  protected override onLetGo(ctx: SimContext): void {
    this.forgetChoice();
    this.reaping = this.broken = this.opened = this.guardUp = false;
    this.swings = LIEUTENANT.opensWithReap ? 2 : 0;
    this.guardT = this.guardLen = 0;
    this.guardAgain = this.yieldUntil = this.runUntil = this.asideUntil = -Infinity;
    this.hangsFrom = null;
    this.outT = 0;
    this.bounced = [];
    this.answer = 0;
    this.siege = null;
    this.siegeSeen = this.siegeAsk = this.wentAt = -Infinity;
    this.upT = this.aloftT = this.belowY = 0;
    this.leftBelow();
    this.stepSpot = this.wayEnd = this.spent = null;
    this.perchAsk.held = null;
    this.forgetBerserk();
    this.leap = null;
    this.calmUntil = -Infinity;
    for (const m of this.squad!.members.values()) if (m instanceof BanditActor && m !== this) m.letGoWithLeader(ctx);
  }
  /** (in a battle others fight beside him: his men are the bandits) */
  private menAlive(): boolean {
    const all = !this.squad!.turn;
    for (const m of this.squad!.members.values()) if ((m as unknown) !== this && m.alive() && (all || (m instanceof BanditActor && !m.isFleeing()))) return true;
    return false;
  }

  protected override combat(ctx: SimContext): void {
    const G = LIEUTENANT.guard;
    const t = this.target(ctx);
    const d = t ? distXZ(this.pos, t.at) : Infinity;
    const hung = t && this.meetsHung(ctx, t, d);
    const level = !!t && this.grounded && (Math.abs(t.at.y - this.pos.y) <= 1 || hung === 'strike');
    if (!this.opened) {
      this.opened = true;
      if (LIEUTENANT.menFirst > 0 && !this.squad!.turn) this.yieldUntil = Math.max(this.yieldUntil, ctx.time + LIEUTENANT.menFirst);
    }
    if (!t) this.forgetChoice();
    const out = this.apart(ctx, ctx.player); // (beyond the edge of a battle's ground: no perch either)
    if (out) this.siege = null;
    else this.watchPerch(ctx, t);
    this.starWalk = false;
    if (this.leap) {
      if (!this.grounded) {
        this.fliesOn(this.leap);
        if (t) this.wantYaw = yawToward(this.pos, t.at);
        return;
      }
      this.leap = null;
      this.vel.x = this.vel.z = 0; // (he lands on the spot he has looked at, and does not slide on from it)
    }
    if (out) {
      this.lower(ctx);
      super.combat(ctx);
      return;
    }
    if (this.siege) {
      // (nothing below runs while he guards, so the question is kept alive here; the way itself he walks from the next step on)
      if (this.walksWays() && !this.spent && this.asksWay(ctx, t)) {
        this.siege = null;
        this.lower(ctx);
        this.releaseMelee();
        if (t) this.wantYaw = yawToward(this.pos, t.at);
        return;
      }
      this.holdPerch(ctx, this.siege);
      return;
    }
    if (this.shuns(ctx, t)) {
      this.dropWay(); // (he is elsewhere when it ends)
      return;
    }
    if (this.holdsRing(ctx, t ? t.at : null)) {
      this.lower(ctx);
      this.outT = 0;
      this.runUntil = -Infinity;
      return;
    }
    if (t && hung === 'aside') {
      this.stepsAside(ctx, t.at, d);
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
    // (due, and still waiting for his turn: he asks on every step, his guard up or down for a moment, or he would lose his place in the queue with each guard)
    if (this.asking && t && level && this.attack(ctx, t.actor, t.at, d, this.bounced.length >= G.bounces)) {
      this.lower(ctx);
      return;
    }
    // (over a swing's height he hangs: nothing comes from him down there, and he does not "stay on" anybody)
    const over = !!t && hung === 'strike' && t.at.y - this.pos.y > BANDIT_AI.swingDy;
    const theirs = !this.guardUp && ctx.time < this.yieldUntil && this.menAlive();
    // ON A WAY to him his guard is down, near him too, until it has served: a rail may stand between them, or a flight. (With no way round it he fights over it)
    const known = t && this.wayTo(t.at);
    if (t && level && (known === 'way' || (known === 'open' && this.railBetween(ctx, t, d)))) {
      this.lower(ctx);
      super.combat(ctx);
      return;
    }
    if (!t || !level || d > (theirs ? LIEUTENANT.stepBack + 1 : G.range + (this.guardUp ? 0.8 : 0))) {
      this.lower(ctx);
      super.combat(ctx);
      return;
    }
    const face = yawToward(this.pos, t.at);
    // THEIR TURN: he falls back and leaves his men the player; one who stays on him meets the guard
    if (theirs && (over || d > LIEUTENANT.crowd)) {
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
    const due = drawn || this.guardT >= this.guardLen;
    if (due && !this.asking && this.attack(ctx, t.actor, t.at, d, drawn)) {
      this.lower(ctx);
      return;
    }
    if (due && this.squad!.turn) this.asking = true;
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

  // ---------------------------------------------------------------- the player in Berserk (shared/berserkRespect.ts)
  private forgetBerserk(): void {
    this.giveDir = this.shunAt = this.seenAt = null;
    this.giveAt = this.lookAt = -Infinity;
    this.others = [];
    this.giveSeen = this.cornered = this.breaksAway = this.torn = false;
    this.hiddenT = 0;
  }
  /** One step of it, in place of his fight. False: the rule does not hold. */
  private shuns(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): boolean {
    const now = this.respect.state();
    const p = ctx.player;
    if (now === 'none' || !p) return false;
    const B = LIEUTENANT.berserk;
    const away = now === 'away';
    // whatever would lead to an attack, or toward him
    this.releaseMelee();
    this.answer = this.outT = 0;
    this.runUntil = -Infinity;
    this.forgetChoice();
    this.starFar = false;
    this.bounced = [];
    if (t) this.shunAt = { ...t.at };
    const foe = this.shunAt ?? p.pos;
    const d = distXZ(this.pos, foe);
    this.wantYaw = yawToward(this.pos, foe);
    if (d < B.leapFrom) this.breaksAway = true;
    else if (d >= BERSERK_RESPECT.keep) this.breaksAway = false;
    if (!this.grounded) {
      this.lower(ctx);
      return true;
    }
    const eyes = { x: p.pos.x, y: p.bounds().max.y - B.eyes, z: p.pos.z };
    if (this.inPicture(ctx, eyes, this.pos.x, this.pos.y, this.pos.z)) {
      this.hiddenT = 0;
      this.seenAt = { ...this.pos };
    } else this.hiddenT += ctx.dt;
    const hidden = this.hiddenT > B.hidden;
    if (!hidden && d >= BERSERK_RESPECT.keep) {
      // far enough: he stands and faces him
      this.giveDir = null;
      this.cornered = false;
      this.lower(ctx);
      return true;
    }
    this.looksRound(ctx, foe, eyes, d, hidden, away);
    if (this.leap) {
      this.lower(ctx);
      this.vel.x = this.leap.x;
      this.vel.z = this.leap.z;
      this.jumpWish = true;
      this.fliesOn(this.leap);
    } else if (this.giveDir) {
      this.lower(ctx);
      const v = Math.min(BERSERK_RESPECT.giveGround, this.pace(ctx, BERSERK_RESPECT.giveGround));
      this.wish = { x: this.giveDir.x * v, z: this.giveDir.z * v };
      this.dropLimit = MOVE.stepHeight;
    } else if (away && this.cornered) this.guardsCornered(ctx);
    else this.lower(ctx);
    return true;
  }
  /** One step of the leap, in the air or off the ground: its speed held. */
  private fliesOn(leap: { readonly x: number; readonly z: number }): void {
    this.wish = { x: leap.x, z: leap.z };
    this.dropLimit = LIEUTENANT.berserk.fall;
  }
  /** CORNERED: his ordinary guard, up for its longest (guard.max) and down for guard.again; no attack comes out of it. */
  private guardsCornered(ctx: SimContext): void {
    if (this.guardUp) {
      this.guardT += ctx.dt;
      if (this.guardT >= LIEUTENANT.guard.max - 1e-9) this.lower(ctx);
    } else if (ctx.time >= this.guardAgain && !this.mateStriking()) {
      this.guardUp = true;
      this.guardT = 0;
      this.guardLen = LIEUTENANT.guard.max;
      this.stats.guards++;
    }
  }
  /** Looks for his way, and for a leap when one is due: at most once every `ask` s, and only when there is something to look for. */
  private looksRound(ctx: SimContext, foe: Readonly<Vec3>, eyes: Readonly<Vec3>, d: number, hidden: boolean, away: boolean): void {
    const B = LIEUTENANT.berserk;
    if (this.giveDir && !this.freeAhead(ctx, this.giveDir)) this.giveDir = null;
    const stale = !this.giveDir || ctx.time - this.giveAt >= B.keepWay - 1e-9 || hidden !== this.giveSeen;
    const due = away && this.breaksAway && !hidden && !this.pushing && ctx.time - this.airAt >= B.onGround + ctx.dt - 1e-9;
    if ((!stale && !due) || ctx.time < this.lookAt - 1e-9) return;
    this.lookAt = ctx.time + B.ask;
    this.others = ctx.level.spawns.enemies
      .filter((s) => s.groupId !== this.groupId && distXZ(s.pos, this.pos) < B.others + B.look + 1 && ctx.actors.some((a) => a.id === s.id && a.faction === 'enemy' && a.alive()))
      .map((s) => s.pos);
    if (stale) {
      this.giveDir = hidden ? this.wayIntoPicture(ctx, eyes) : this.wayBack(ctx, foe, eyes, d);
      this.giveAt = ctx.time;
      this.giveSeen = hidden;
    }
    if (due) this.leap = this.leapBack(ctx, foe, eyes, d);
    if (this.leap) this.giveDir = null;
    // (on his feet between two leaps he does not know yet: the next look tells)
    this.cornered = !this.leap && !this.giveDir && (due || !this.breaksAway);
  }
  /** Of the ways off from the player, the one with the most free ground that he is seen on. */
  private wayBack(ctx: SimContext, foe: Readonly<Vec3>, eyes: Readonly<Vec3>, d: number): { x: number; z: number } | null {
    const B = LIEUTENANT.berserk;
    const back = yawToward(foe, this.pos);
    let best: { x: number; z: number } | null = null;
    let most = -Infinity;
    for (const k of BACK) {
      const yaw = back + k * TURN;
      let free = 0;
      let dark = 0;
      this.along(ctx, this.pos, yaw, B.look, true, (l, x, y, z) => {
        if (this.inPicture(ctx, eyes, x, y, z)) {
          free = l;
          dark = 0;
        } else dark += B.stride;
        return dark > B.dark;
      });
      if (Math.sqrt(d * d + free * free + 2 * d * free * Math.cos(k * TURN)) < d + B.gain) continue;
      const score = free - Math.abs(k) * B.straight;
      if (score <= most + 1e-9) continue;
      most = score;
      best = { x: Math.sin(yaw), z: Math.cos(yaw) };
    }
    return best;
  }
  /** OUT OF THE PICTURE: the shortest way back into it, toward the player too; none: toward where he was last seen. */
  private wayIntoPicture(ctx: SimContext, eyes: Readonly<Vec3>): { x: number; z: number } | null {
    const B = LIEUTENANT.berserk;
    const back = yawToward(eyes, this.pos);
    let best: { x: number; z: number } | null = null;
    let least = Infinity;
    for (const k of ROUND) {
      const yaw = back + k * TURN;
      let seen = Infinity;
      this.along(ctx, this.pos, yaw, B.look, true, (l, x, y, z) => {
        if (this.inPicture(ctx, eyes, x, y, z)) seen = l;
        return seen < Infinity;
      });
      if (seen >= least) continue;
      least = seen;
      best = { x: Math.sin(yaw), z: Math.cos(yaw) };
    }
    if (best || !this.seenAt || distXZ(this.pos, this.seenAt) < B.ahead) return best;
    const yaw = yawToward(this.pos, this.seenAt);
    const d = { x: Math.sin(yaw), z: Math.cos(yaw) };
    return this.freeAhead(ctx, d) ? d : null;
  }
  /** THE LEAP: the longest that ends well, first along the way he has just found to be the most open, then back from the player, last past him; where a way
   *  leads on from. None such: the one with the most ground behind it. Its speed; null: none. */
  private leapBack(ctx: SimContext, foe: Readonly<Vec3>, eyes: Readonly<Vec3>, d: number): { x: number; z: number } | null {
    const B = LIEUTENANT.berserk;
    const back = yawToward(foe, this.pos);
    const yaws = ROUND.map((k) => back + k * TURN);
    let best: { x: number; z: number } | null = null;
    let most = -1;
    if (this.giveDir) yaws.unshift(Math.atan2(this.giveDir.x, this.giveDir.z));
    for (const far of B.leaps)
      for (const yaw of yaws) {
        const ux = Math.sin(yaw);
        const uz = Math.cos(yaw);
        const x = this.pos.x + ux * far;
        const z = this.pos.z + uz * far;
        if (Math.hypot(x - foe.x, z - foe.z) < d + B.leapGain || !this.mayBeAt(ctx, x, z)) continue;
        const y = this.footing(ctx, x, z, this.pos.y, B.rise);
        if (y === null || !this.inPicture(ctx, eyes, x, y, z)) continue;
        const v = this.flight(ctx, ux, uz, far, y);
        if (v === null) continue;
        const spot = { x, y, z };
        if (!this.walk(ctx, spot) && !this.levelBetween(ctx, foe, spot)) continue;
        const on = this.wayOn(ctx, foe, spot);
        if (on <= most) continue;
        most = on;
        best = { x: ux * v, z: uz * v };
        if (on >= B.leapOn) return best;
      }
    return best;
  }
  /** m of free ground that lead on from `spot`, off from the player: the longest way, looked at no farther than it takes. */
  private wayOn(ctx: SimContext, foe: Readonly<Vec3>, spot: Readonly<Vec3>): number {
    const B = LIEUTENANT.berserk;
    const back = yawToward(foe, spot);
    let most = 0;
    for (const k of BACK) {
      this.along(ctx, spot, back + k * TURN, B.look, true, (l) => {
        most = Math.max(most, l);
        return false;
      });
      if (most >= B.leapOn) break;
    }
    return most;
  }
  /** The speed that brings him down `far` m along (ux, uz) on a floor at `y`, by the motor's own jump; null: too fast, no room for his
   *  body on the arc, or something under it he may not come down on (a blow can stop him anywhere). */
  private flight(ctx: SimContext, ux: number, uz: number, far: number, y: number): number | null {
    const B = LIEUTENANT.berserk;
    const ys: number[] = [];
    let vy: number = NINJA.jumpSpeed;
    let h = this.pos.y;
    while ((vy > 0 || h > y) && ys.length < 120) {
      vy = applyGravity(vy, FIXED_DT);
      h += vy * FIXED_DT;
      ys.push(h);
    }
    const v = far / (ys.length * FIXED_DT);
    if (v > B.leapSpeed) return null;
    for (let i = 1; i < ys.length - 1; i += 2) {
      const l = (far * (i + 1)) / ys.length;
      const x = this.pos.x + ux * l;
      const z = this.pos.z + uz * l;
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: ys[i] + 0.02, z }, radius: R, height: this.stand }))) return null;
      if (!this.mayBeAt(ctx, x, z) || this.footing(ctx, x, z, this.pos.y, B.rise, false) === null) return null;
    }
    return v;
  }
  /** Level open ground all the way from the player to `q`? (so that he can come after him) */
  private levelBetween(ctx: SimContext, foe: Readonly<Vec3>, q: Readonly<Vec3>): boolean {
    const far = distXZ(foe, q);
    let end = Infinity;
    this.along(ctx, { x: foe.x, y: groundTopY(ctx.physics, foe.x, foe.z, foe.y + 0.05), z: foe.z }, yawToward(foe, q), far, false, (l, _x, y) => {
      if (l >= far - 1e-6) end = y;
      return false;
    });
    return Math.abs(end - q.y) <= MOVE.stepHeight;
  }

  // WHERE HE MAY GO: along() for a way on foot, mayBeAt() and footing() for the spot a leap ends on and what lies under it
  /** Walks `far` m along `yaw` in his mind, from `from`: `each` is told of every stride he may make (m so far, his feet) and ends it with
   *  true. `his`: his own bounds count too (off: only the ground does). */
  private along(ctx: SimContext, from: Readonly<Vec3>, yaw: number, far: number, his: boolean, each: (l: number, x: number, y: number, z: number) => boolean): void {
    const ux = Math.sin(yaw);
    const uz = Math.cos(yaw);
    let y = from.y;
    for (let l = 0; l < far - 1e-6; ) {
      l = Math.min(far, l + LIEUTENANT.berserk.stride);
      const x = from.x + ux * l;
      const z = from.z + uz * l;
      if (his && !this.mayBeAt(ctx, x, z)) return;
      if (this.tooSteep(ctx, x + ux * R, z + uz * R, y, ux, uz)) return;
      const g = this.footing(ctx, x, z, y, MOVE.stepHeight);
      if (g === null || each(l, x, g, z)) return;
      y = g;
    }
  }
  /** The next `ahead` m of the way he is on, asked on every step. */
  private freeAhead(ctx: SimContext, dir: { readonly x: number; readonly z: number }): boolean {
    let free = 0;
    this.along(ctx, this.pos, Math.atan2(dir.x, dir.z), LIEUTENANT.berserk.ahead, true, (l) => {
      free = l;
      return false;
    });
    return free >= LIEUTENANT.berserk.ahead - 1e-6;
  }
  /** Inside the world and his border (and his battle's ground), and not at the post of others. Out there already: no farther out, no nearer to them. */
  private mayBeAt(ctx: SimContext, x: number, z: number): boolean {
    const B = LIEUTENANT.berserk;
    const w = ctx.level.bounds;
    if (x < w.min.x + R || x > w.max.x - R || z < w.min.z + R || z > w.max.z - R || this.barred(x, z)) return false;
    const q = { x, y: 0, z };
    const post = this.postOf();
    const off = distXZ(q, post);
    if (off > (this.letGo?.post ?? B.post) - B.margin && off >= distXZ(this.pos, post)) return false;
    return this.others.every((o) => distXZ(q, o) >= Math.min(B.others, distXZ(this.pos, o)));
  }
  /** The height of his feet at (x, z), coming from a floor at `y` at most `by` m higher or lower; null: no footing, no room, a hazard, or
   *  water deeper than he wades. `stands`: with his whole body on it and room to stand there (off: only what lies under a leap). */
  private footing(ctx: SimContext, x: number, z: number, y: number, by: number, stands = true): number | null {
    const phys = ctx.physics;
    const g = groundTopY(phys, x, z, y + by + 0.05);
    if (!Number.isFinite(g) || Math.abs(g - y) > by + 0.05) return null;
    if (!supportedAt(phys, { x, y: g, z }, x, z, R, this.stand, stands ? MOVE.stepHeight : 2 * by)) return null;
    const w = waterAtNear(phys, x, z);
    if (w && w.surfaceY - phys.groundHeight(x, z, g + 0.05).y > BANDIT_KING.pursuit.wadeDepth) return null;
    if (!stands) return g;
    for (const sx of [-R, R]) for (const sz of [-R, R]) if (g - phys.groundHeight(x + sx * 0.8, z + sz * 0.8, g + 0.05).y > MOVE.stepHeight) return null;
    return this.fits(ctx, x, g, z) ? g : null;
  }
  /** Do the player's eyes see his chest, with his feet there? */
  private inPicture(ctx: SimContext, eyes: Readonly<Vec3>, x: number, y: number, z: number): boolean {
    return ctx.physics.lineOfSight(eyes, { x, y: y + LIEUTENANT.berserk.chest, z });
  }

  /** One attack out of the guard: `riposte` = the ordinary swing two bounces drew. */
  private attack(ctx: SimContext, foe: Actor, at: Vec3, d: number, riposte: boolean): boolean {
    if (this.respect.state() !== 'none' || ctx.time < this.calmUntil - 1e-9) return false; // THE PLAYER IN BERSERK
    if (this.evading()) return false; // (a star glances off him just now)
    this.rearmAt = -Infinity;
    // (no attack started that he knows cannot arrive: nothing solid between them, for either swing)
    // (at one who hangs each swing is asked for itself, below)
    const hangs = this.hung && this.walksWays();
    if (!hangs && !ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, { x: at.x, y: at.y + 1, z: at.z })) return false;
    const next = () => this.swings >= 2 || d > BANDIT_AI.swingStart || this.rng.chance(LIEUTENANT.reapChance);
    // (in a battle it is settled once and kept until he has begun: refused the turn, he would draw again on every step)
    const due = this.swings > 0 && (this.squad!.turn ? (this.choice ??= next()) : next());
    const reap = due && (!riposte || LIEUTENANT.drawnAny) && (!hangs || this.touchesHung(ctx, { actor: foe, at }, true, this.reapFrom(at, d)));
    if (reap) {
      if (!this.canReach(ctx, foe, at, d) || !this.openStrike(ctx, at, LIEUTENANT.reap.telegraph, 'sweep')) return false;
      this.forgetChoice();
      this.reaping = true;
      this.swings = 0;
      this.stats.reaps++;
      return true;
    }
    if (d > BANDIT_AI.swingStart || Math.abs(angleDiff(this.yaw, yawToward(this.pos, at))) > (BANDIT_AI.swingConeDeg * Math.PI) / 180) return false;
    if (hangs && !this.touchesHung(ctx, { actor: foe, at }, false)) return false;
    if (!this.openStrike(ctx, at, BANDIT.swing.telegraph, 'slash')) return false;
    this.forgetChoice();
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
    const q = this.reapFrom(at, d);
    return distXZ(q, this.pos) < 1e-3 || (!this.leavesArena(ctx, q.x, q.z) && this.supported(ctx, this.pos, q.x, q.z));
  }
  /** Where the reaping swing's step takes him. */
  private reapFrom(at: Readonly<Vec3>, d: number): Vec3 {
    const s = Math.min(LIEUTENANT.reap.step, Math.max(0, d - BANDIT_AI.shuffleStop));
    const l = Math.max(d, 1e-3);
    return { x: this.pos.x + ((at.x - this.pos.x) / l) * s, y: this.pos.y, z: this.pos.z + ((at.z - this.pos.z) / l) * s };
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
    if (this.squad!.turn) {
      // (in a battle the turn decides who is next)
      this.yieldUntil = -Infinity;
      this.guardAgain = ctx.time + recover;
      return;
    }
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
    return this.cutOf(this.reaping);
  }
  /** The wedge of the one swing or the other, from where he stands and as he faces now. */
  private cutOf(reap: boolean): Wedge {
    if (!reap) return { ...super.wedge(), radius: LIEUTENANT.swingRadius };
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
