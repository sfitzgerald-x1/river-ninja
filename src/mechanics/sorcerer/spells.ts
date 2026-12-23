// THE SORCERER's numbers and spells: a small FAN of fire bolts and a small closing RING, both lesser forms of the Dragon
// Empress's. Written from the contract's text (groundTell / fireZone) and the shared fire field; nothing of hers is used.
// Where his fire may lie is decided here (`patchAllowed`), so a level author cannot make it unfair by placement alone.
import type { Actor, InputState, Level, ProjectileLike, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, dist3, distXZ, forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { fewer, harms, MARK, placesOf, riversNear, type Mark } from './mark';
import { nextTellId } from '../boss/groundTells';
import { flightPath, solveShot } from '../archer';
import { waterAtNear } from '../shared/water';
import { hazardAt } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { isPhased } from '../shared/perception';
import { fireReachFrom } from '../shared/firepath';
import { hostileTo } from '../shared/hitbox';
import { FIRE, MOVE } from '../shared/tuning';

/** His numbers (the Mechanics Lead's second frame, 2026-12-22: "he should be able to fly at all times"). */
export const SORCERER = {
  hp: 44, // the user, the player now starting with three shurikens: "Actually make it 6, two full sets of 3" (8 each: five leave him 4, the sixth kills; it was five of five, 36). One thrown from hiding counts double: then four more. Three fire bolts (18); five air swipes (10). More than a red ninja's 40, by his word
  // --- in the air for the whole fight ---
  calmAloft: false as boolean, // THE FLAG: false = calm, he stands at his post and can be assassinated there; true = he hovers there too (then only a throw from hiding, at double damage, rewards stealth)
  height: 3.0, // m from the ground under him to his feet, the whole fight long. The user: "He shouldnt sink down, he should charge his staff"; so he hangs where an ordinary jump reaches him (with the key held: 53 of 60 strokes pressed at any moment meet him up to 3.3 m, 40 of 60 at 4.0)
  near: { within: 16 as number, before: 8, over: 3.3 as number, clear: 1.0 }, // (`before`: the way he moved before, close = false. 16: well beyond the 8 to 12 m he fights from, so that he hangs there already when the player comes. At 8 he sank by up to 1.7 m on a slope as the player ran in; the user: "He shouldnt sink down") while the player is nearer than `within` (m, over the ground) his feet are at most `over` m above where the player last stood, however high the ground under him is, but never less than `clear` m over that ground: there too an ordinary jump is to bring the sword to him. On level ground it changes nothing
  takeOff: 7, // m/s up: about 1 s to his height
  close: true as boolean, // THE FLAG (the user: "sorcerors now stay at too far of a distance to attack, that needs to change"): true = he keeps the distance, gives the ground and has the opening of CLOSE, below; false = he keeps keepMin to keepMax, backs off at `fly` and darts away (`dart`), as before
  keepMin: 15, // m (over the ground) he keeps from the player: from here the game's camera, as it stands, holds him whole in the frame at his height …
  keepMax: 18, // … and well inside the throw's auto-target (24 m) and lock-on (30 m)
  castRange: 22, // the farthest he casts from
  edge: 5, // m/s outward, inside his band, while his hat or hand is cut off by the edge of the player's screen
  drift: 2.4, // m/s between casts, while the distance suits him
  fly: 11, // m/s backing away or closing up: faster than the player's run (8.5), slower than his sprint (12.5). (At 9 a player who kept running at him held him inside 12.5 m, half out of the frame, for 80 % of the time, on open ground)
  cross: 6, // m/s along the way between the place where he waits and his fighting ground, when they are two (EnemySpawn.fightAt)
  dart: { within: 8, speed: 18, reach: 13, every: 0.4 }, // (every 0.8: a sprinter was under him 37 % of the time, nearly all of it at the edge of his ground; at 0.4 never) a player this near (m) is left behind in one committed dart, past him if there is no room behind; s between darts
  overWater: true as boolean, // water counts as open ground (never the far bank), and he keeps his height above its surface
  apart: 8 as number, // m two of him keep between them, where they can (0 = no such rule; one alone never asks)
  leash: 22, // m from his post: his own ground (see `Ground` in flight.ts for the lines he never crosses)
  // --- his rhythm ---
  charge: 1.2, // the tell, as long as the Empress's
  release: 0.35, // the casting pose
  rest: 3.0, // s at least from a cast to the next charge: the player's time to throw with no spell coming
  early: false as boolean, // OFF, kept for his next version (the Captain): his first charge begins while he is still rising, as soon as he has seen somebody
  ready: 0.3, // s from noticing the player to his first charge at the soonest (1.0: alone, a player with nothing but his sword felled him before a spell in 30 of 40 fights)
  // --- struck ---
  warp: { on: true as boolean, perCast: 1 as number }, // THE FLAG (the user: "He should warp before getting hit and can only be hit while mid cast with a shuriken"): true = outside a cast he is gone before anything lands and casts again where he arrives, mid-cast only a shuriken lands and the spell goes on (sorcerer.ts `evades`; the warp's own numbers: warp.ts); false = he takes every blow, as before (reel, shaken, CLOSE.staff.light / shuriken)
  reel: 0.55, // s thrown about in the air by any hit (it breaks a charge) …
  reelHard: 0.9, // … by a heavy one
  shaken: 2.0, // s at least from a hit to his next charge
  shove: 6, // m/s
  // --- spells ---
  // THE FAN. The middle bolt is meant for him. The other two come down later, on the two places he reaches only if he then runs on in one
  // direction all the time: react: s after the throw he may change his course; late: s after it they land, at least `after` s behind the
  // middle one. (At a fixed 20 degrees to each side they passed just as far beside him as one step or one roll takes him: of 420 clear
  // dodges at 8 to 12 m, 131 ended in one of them; fan.test.ts)
  // KNOWN, and left so by the lead: who turns his camera away and runs in a straight line escapes them (after 1.35 s that line is 4 m from the
  // arc). Five bolts, and three aimed by how he moves at the throw, were measured: neither met every runner
  fan: { bolts: 3, react: 0.33, late: 1.35, after: 0.4, speed: 14, gravity: 9, radius: 0.25, life: 2.6, damage: 1, low: 0.4 }, // low: m under the chest it is aimed (the bolts come down steeply, so one a little long still meets the body). The middle bolt goes where the player's SEEN speed and turning take him: holding one course is hit, turning, stopping or rolling is not. (The archers' half share of the speed fell behind a runner: 1 heart lost to 7 fans)
  ring: { outer: 2.0, closeTime: 0.5, thickness: 0.8, damage: 1, knockback: 2 }, // 2.0 m (the Lead's ruling): from its centre, 0.35 s after the mark, moving or rolling straight out gets clear; sneaking out is not promised (he has been seen)
  // THE RING IN THE DUEL (the user: "the sorceror needs a second attack"): a player who has stayed within `within` m for `still` s when a charge begins
  // gets the ring round his feet, also when he sees the sorcerer whole; never more than `running` of them in a row, then the bolts come.
  // (lapse: s he holds back, with nothing else to cast, after which a row of them is over: else a player who
  // turned his back on him would be left alone for good after two rings)
  ringFor: { on: true as boolean, still: 1.0, within: 1.0, running: 2, lapse: 3.0 },
  // THE CAGE (the user: "I can essentially run fast and dodge it consistently", and "it should encircle the player to restrict movement"): a closed
  // circle of STANDING fire round one who keeps running, or keeps to one patch of ground. Only the fire hurts; the ground inside is safe, and he goes on
  // throwing into it. ONE cast: warning, circle and fans. EVERY number of it is here and nowhere twice (what follows from two of them is worked out)
  cage: {
    on: true as boolean,
    alone: true as boolean, // only while nobody else of his group is alive
    lies: 0.75 as number, // s: the last of the warning (`charge`), in which the circle lies still. Until then it goes along, its middle as far ahead of the player as his pace takes him in just this time …
    ease: 0.25, // … s: the pace and the course he is seen to have, smoothed over this …
    radius: 5.5 as number, // … and never farther ahead than this, m: so he is always in it, or at its rim
    stands: 4.5 as number, // s
    half: 0.1, // m, half the flame's thickness (FEET_REACH comes to it: the band is 0.8 m, and a roll begun up to 2 m before it comes out of it unhurt)
    hurtHeight: 2.8 as number, // m: one ordinary jump (2.2) does not clear it
    damage: 1,
    knockback: 6, // m/s, back to the side he came from: out of the band before he has his legs again
    every: 2.5, // s from one burn to the next: who keeps running into it is held back all the time, and it costs him two hearts at most (at 2.0 a stubborn sprinter lost 3 of his 4)
    holds: 12, // m/s for each metre he is in it, and at most …
    back: 4, // … m/s, away from the fire: so it holds one who neither rolls nor phases, also in the moment he is safe after a hit
    fans: { most: 2, first: 0.5, every: 2.2 }, // how many; s from the rise to the first, and from one to the next
    after: true, // his opening lasts until CLOSE.staff.still after the fire has fallen: behind it nobody can strike him
    turn: 4, // rad/s: the sharpest curve he believes of a player inside (along the fire at a run it is about 2.7)
    again: 8, // s at least from the fall of one to the warning of the next
    moves: 3, // m/s: nobody slower than this as it begins
    near: 6, // m over the ground: nobody nearer to him than this gets it (he is about to strike) …
    heads: Math.PI / 4, // … rad: nor anybody whose course is nearer than this to the way to him: he comes AT him
    runs: { still: 1.0, faster: 6, sway: 0.25, turn: 1.6 }, // a steady course: s it has lasted, m/s, rad it may stray from an even curve, and the rad/s of the sharpest (a sprint round him at 8 m)
    patch: { still: 2.0, within: 4.5, goes: 4 }, // one patch of ground: s, m from its middle, and the m he has gone on it in that time (he moves)
    ground: { step: 0.5, drop: 0.75, out: 1.5, bearings: 32, shut: 0.25, shrine: 15 }, // m from one place asked to the next, and the most the second lies higher or lower; m of the same ground outside the rim, asked on so many bearings, of which at most this share may lack it; m from its fire to a shrine
  },
  patch: { wide: 0.6, touch: 0.85, radius: 0.75, burn: 2.5, grace: 0.5, hurtHeight: 0.6, astray: 0.4 }, // wide: m to each side that a streak is marked, and the mark of a place where nothing burns: so far a bolt touches who stands there, however he is turned (its 0.25 and his 0.35), so no flame spares him. touch: m: the farthest it can touch him, across the corner; where it harms: mark.ts. astray: m: a bolt that comes down farther than this from where it was to land lights nothing
  // --- fairness ---
  shotSpacing: 0.8, // s between his fire's arrival and a squad-mate's shot (the squad's shot book)
  turnTail: 2.0, // s after a cast that he still holds his archer's turn
  screenEdge: 0.96, // the fan starts only while his whole figure is inside this part of the player's screen …
  figure: { top: 2.1, half: 0.8 }, // … m: to the tip of his hat, and to each side as far as his charging hand and its flame
  shrineClear: 3, // m from a shrine to the edge of his burning ground
  passWidth: 1.5, // m of open ground that must stay beside a patch
} as const;

/** HOW HE MOVES WHILE SORCERER.close IS TRUE: a player who goes for him gets to him, and after every spell he hangs within a sword's reach. */
export const CLOSE = {
  keepMin: 8, // m (over the ground) he likes to keep from the player: nearer, he gives ground …
  keepMax: 12, // … farther, he comes closer
  give: { speed: 5.1, far: 4, hold: 1.0, charging: 8.0 }, // giving ground. m/s: 60 % of the player's run (8.5), so a runner gains on him; m at a time; s he then stays where he is. While he charges: m/s, still slower than a runner, and without a stop, or a player who only runs would never see a spell
  // THE STAFF. The user: "He shouldnt sink down, he should charge his staff". From one spell to the next he charges it, SORCERER.rest and
  // then SORCERER.charge (the warning) long, at one height. still: s after a spell that he hangs still, whatever comes: the player's opening.
  // Then he may move, and what the staff holds stays. A light blow or a shuriken sets the charge back (s), together never more than `most`
  // in one charge, so that they alone never stop a warning that runs; a heavy stroke or Ink Fire breaks it, and he begins from nothing
  staff: { still: 1.9, light: 0.6, shuriken: 0.3, most: 1.2 },
  // a player who has been this near (m) for this long (s) without a break: he leaves him in one dash (m, m/s), free after each opening and else once in `every` s; when it is not free he sinks to him, as after a spell, instead of hanging over his head out of reach
  leave: { within: 4, after: 0.15, late: 0.5, reach: 9, speed: 18, every: 5 },
  flight: 0.9, // s his bolts take at least to a player: from near by they fly slower, or who sees them leave him (0.33 to 0.4 s) could not get out of their way (at 14 m/s from 4 to 5 m: 37 hits of 39 fans, dodged at 0.33 s)
  clean: 3, // m round the place he hangs over in which his fire leaves no burning ground: who runs in to strike him in his opening is not to stand in fire
  afterDash: 0.3, // s from the end of his dash to his next charge at the soonest: its warning is seen whole from where he stops
} as const;

export type Spell = 'fan' | 'ring' | 'cage';
/** A feet centre this far past the flame still counts as touched: published in the ring's half-width. */
const FEET_REACH = 0.3;
export const RING_HALF = SORCERER.ring.thickness / 2 + FEET_REACH;
/** … and in the cage's: a feet centre this near to its circle is in the fire. */
export const CAGE_HALF = SORCERER.cage.half + FEET_REACH;
const BOLT = { speed: SORCERER.fan.speed, gravity: SORCERER.fan.gravity, flatTime: 0, life: SORCERER.fan.life };
/** Where the bolts leave him: his raised palm, above the feet. */
export const PALM = 1.3;

/**
 * Is a body standing (or hovering) with its feet at `feet` WHOLE on the player's screen, and in his sight? From the step's
 * own camera (position, look, field of view: 60° and 16:9 when the input does not say, as InputState documents).
 */
export function wholeOnScreen(ctx: SimContext, feet: Vec3): boolean {
  const { top: height, half } = SORCERER.figure;
  const i = ctx.input;
  for (const y of [0, height]) if (!inFrame(i, { x: feet.x, y: feet.y + y, z: feet.z }, half)) return false;
  return ctx.physics.lineOfSight(i.cameraPos, { x: feet.x, y: feet.y + height * 0.6, z: feet.z });
}
/** Is `p`, and `half` m to each side of it, inside this step's picture? */
function inFrame(i: InputState, p: Vec3, half: number): boolean {
  const tanY = Math.tan((i.fovY ?? Math.PI / 3) / 2) * SORCERER.screenEdge;
  const tanX = tanY * (i.aspect ?? 16 / 9);
  const cp = Math.cos(i.cameraPitch);
  const sp = Math.sin(i.cameraPitch);
  const cy = Math.cos(i.cameraYaw);
  const sy = Math.sin(i.cameraYaw);
  const d = { x: p.x - i.cameraPos.x, y: p.y - i.cameraPos.y, z: p.z - i.cameraPos.z };
  const flat = d.x * sy + d.z * cy; // along the look, over the ground
  const depth = flat * cp + d.y * sp;
  return depth >= 0.1 && Math.abs(-d.x * cy + d.z * sy) + half <= depth * tanX && Math.abs(d.y * cp - flat * sp) <= depth * tanY;
}

// ---------------------------------------------------------------- where fire may lie
const wet = (ctx: SimContext, p: Vec3): boolean => {
  const w = ctx.physics.waterAt(p.x, p.z);
  if (w && w.depth > FIRE.waterDepth) return true;
  return ctx.physics.inZone({ min: { x: p.x - 0.1, y: p.y - 0.1, z: p.z - 0.1 }, max: { x: p.x + 0.1, y: p.y + 0.1, z: p.z + 0.1 } }, 'deepWater');
};
/** Is `p` inside a hunt's lantern glade (grown by `margin`)? */
export function inGlade(level: Level, p: Vec3, margin = 0): boolean {
  for (const h of level.hunts ?? []) for (const g of h.glades ?? []) if (distXZ(p, g.pos) <= g.radius + margin) return true;
  return false;
}
/** Is `p` within `r` m of a resume shrine (the archers' height band `dy`)? */
export function nearShrine(level: Level, p: Vec3, r: number, dy = Infinity): boolean {
  for (const c of level.checkpoints ?? []) if (c.shrine && distXZ(p, c.pos) <= r && Math.abs(p.y - c.pos.y) <= dy) return true;
  return false;
}
/** The bare terrain under `feet`, or null when he stands on a solid (a deck, a roof, a crate): low fire lies on terrain. */
export function terrainUnder(physics: PhysicsWorld, feet: Vec3): Vec3 | null {
  const g = physics.groundHeight(feet.x, feet.z, feet.y + 0.3);
  const t = physics.terrainHeight(feet.x, feet.z);
  return g.solid === null && Math.abs(g.y - t) < 0.05 ? { x: feet.x, y: t, z: feet.z } : null;
}
/** Do steps lie within `r` m of `p`? Until flames are made from the harm on each tread (the stair's own cure), no spell of his begins whose flames
 *  would lie there. Known by the tag of the tread ('temple-step', 'walk-stair', 'stair'; not a stepping stone). */
export function onSteps(physics: PhysicsWorld, p: Vec3, r: number): boolean {
  const near = physics.querySolids({ min: { x: p.x - r, y: p.y - 1.5, z: p.z - r }, max: { x: p.x + r, y: p.y + 1.5, z: p.z + r } });
  return near.some((s) => /(^|-)(step|stair)s?$/.test(s.tag ?? ''));
}
/** The nearest point to `p` on the line from `a` to `b`, over the ground. */
export function nearestOn(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return { x: a.x + dx * t, y: a.y, z: a.z + dz * t };
}

const RAYS = 24;
/**
 * Does a patch at `c` leave a way past? The ground just round it is sampled as a circle of bearings a body can stand on.
 * If the open bearings form ONE arc (or the whole circle), every two points beside the patch stay joined round it. Two or
 * more arcs mean it may stand across a way: then the shared fire-path flood must join them with a lane of
 * SORCERER.passWidth, or the patch is not lit.
 */
export function leavesWay(ctx: SimContext, c: Vec3, radius: number): boolean {
  const fire = fireField(ctx.physics);
  const body = BODY_SIZE.player.radius;
  const lane = SORCERER.passWidth / 2;
  const at = (i: number, d: number): Vec3 | null => {
    const f = forwardFromYaw((i / RAYS) * Math.PI * 2);
    const x = c.x + f.x * d;
    const z = c.z + f.z * d;
    const y = ctx.physics.groundHeight(x, z, c.y + MOVE.stepHeight + 0.6).y;
    const p = { x, y, z };
    if (Math.abs(y - c.y) > 1.2 || hazardAt(ctx.physics, p) || fire.burns(ctx, p, 'player')) return null;
    return ctx.physics.isFree({ min: { x: x - body, y: y + MOVE.stepHeight, z: z - body }, max: { x: x + body, y: y + 1.6, z: z + body } }) ? p : null;
  };
  // (a bearing is open when the whole lane beside the patch is: its inner edge, its middle and its outer edge)
  const open = Array.from({ length: RAYS }, (_, i) => [body, lane, 2 * lane - body].every((d) => at(i, radius + d) !== null));
  const starts: number[] = [];
  for (let i = 0; i < RAYS; i++) if (open[i] && !open[(i + RAYS - 1) % RAYS]) starts.push(i);
  if (starts.length <= 1) return open.some(Boolean);
  // the middle of each arc, clear of the candidate by the lane's half-width
  const sides = starts.map((s) => {
    let n = 0;
    while (open[(s + n) % RAYS]) n++;
    return at((s + Math.floor((n - 1) / 2)) % RAYS, radius + lane + 0.05);
  });
  if (sides.some((p) => p === null)) return false;
  const span = radius + 5;
  const flood = fireReachFrom(ctx, sides[0]!, { rect: { x0: c.x - span, z0: c.z - span, x1: c.x + span, z1: c.z + span }, candidate: { pos: c, radius }, halfWidth: lane });
  return sides.slice(1).every((p) => flood.reaches(p!));
}

/** May his burning ground be lit at `at`? Terrain only (never a deck), dry, no hazard, clear of shrines and glades, a way left. */
export function patchAllowed(ctx: SimContext, at: Vec3): Vec3 | null {
  const r = SORCERER.patch.radius;
  const g = terrainUnder(ctx.physics, at);
  if (!g || wet(ctx, g) || hazardAt(ctx.physics, g)) return null;
  if (nearShrine(ctx.level, g, SORCERER.shrineClear + r) || inGlade(ctx.level, g, r)) return null;
  return leavesWay(ctx, g, r) ? g : null;
}

export interface Cage {
  /** its middle, on the ground */
  centre: Vec3;
  tellId: number;
  litAt: number | null;
  /** it goes along no more */
  lies: boolean;
  /** fans of its cast that have still to leave him */
  fans: number;
  /** on which side of its fire each body was last seen: -1 inside, 1 outside */
  sides: Map<number, 1 | -1>;
  /** whom it has burned, and when last */
  burned: Map<number, number>;
}
export interface Ring {
  centre: Vec3;
  tellId: number;
  /** clear distance from the centre along RING_RAYS rays (groundTell.reach) */
  reach: number[];
  litAt: number | null;
  hit: Set<number>;
}
type Bolt = ProjectileLike & { cut?(): void; isStuck?(): boolean };
/** m over the ground: a bolt that flies no higher touches who stands there. */
const REACHES = MARK.reach;
/** A place he has announced one of his bolts will come down on ('fireDisc'), until it is lit or called off. */
interface Spot {
  tellId: number;
  /** its middle, as announced */
  centre: Vec3;
  /** the ground burns there afterwards; false: it only comes down there, and hits (water, a floor, beside a shrine, right under him) */
  burns: boolean;
  /** it comes down on water: the height of the surface, where it goes out */
  surface: number | null;
  /** it does not come down there: it flies past, low enough to touch who stands there */
  past: boolean;
  /** where the bolt itself was to come down (the foot of a wall burns when its face is hit) */
  lands: Vec3;
  /** its way there from the throw, step by step */
  path: Vec3[];
  /** sim time of its landing */
  due: number;
  /** its bolt is down before its time (it met a body, or something put in its way right at the place): the ground burns all the same, when it is due */
  met: boolean;
}
/** Sim times are sums of steps: two that are this near (s) are the same step. */
const SAME = 1e-6;

interface Way {
  /** where it comes down, or where its life ends */
  at: Vec3;
  /** s after the throw; and the surface it goes out on, if it comes down on water */
  after: number;
  surface: number | null;
  down: boolean;
  /** THE SLANT: a bolt does not fall from above, it comes in flat, and touches who stands under its last metres before it is down. The last
   *  stretch on which it flies low enough for that, a standing body and its own radius over the ground (or over the surface, for one who swims):
   *  where it begins, where it ends (on the ground under it), and when it is there. null: it flies over the head of anybody who stands. */
  low: { from: Vec3; to: Vec3; after: number; /** its real way from over `from` on */ flown: Vec3[] } | null;
  /** its way, step by step, to `at` */
  path: Vec3[];
}
/** The way of a bolt thrown from `from` with `vel` if nobody is in it: its real path, step by step (flightPath), against terrain, solids and the
 *  surface of any water deeper than FIRE.waterDepth, where it goes out. It flies in the very step it leaves him, so the first stretch of it is
 *  flown 0 s after the throw. */
function wayOf(ctx: SimContext, from: Vec3, vel: Vec3): Way {
  const path = flightPath(from, vel, BOLT.life, BOLT);
  const near = riversNear(ctx.physics, path[0], path[path.length - 1], 0.5); // (seen from above its way is a straight line)
  let end = path.length - 1;
  let way: Omit<Way, 'low' | 'path'> = { at: { ...path[end] }, after: (end - 1) * FIXED_DT, surface: null, down: false };
  for (let i = 1; i < path.length && !way.down; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const h = ctx.physics.raycast(a, b);
    const w = waterAtNear(ctx.physics, b.x, b.z, near);
    const after = (i - 1) * FIXED_DT;
    if (w && w.depth > FIRE.waterDepth && b.y <= w.surfaceY && a.y > w.surfaceY) {
      const t = (a.y - w.surfaceY) / (a.y - b.y);
      if (!h || t < h.t) way = { at: { x: a.x + (b.x - a.x) * t, y: w.surfaceY, z: a.z + (b.z - a.z) * t }, after, surface: w.surfaceY, down: true };
    }
    if (h && !way.down) way = { at: { ...h.point }, after, surface: null, down: true };
    if (way.down) end = i;
  }
  const under = (p: Vec3): Vec3 | null => {
    const w = waterAtNear(ctx.physics, p.x, p.z, near);
    const y = Math.max(ctx.physics.groundHeight(p.x, p.z, p.y).y, w ? w.surfaceY - MOVE.shallowDepth : -Infinity);
    return p.y - y <= REACHES ? { x: p.x, y: w ? Math.max(y, w.surfaceY) : y, z: p.z } : null;
  };
  let low = null as Way['low'];
  let first = 0;
  for (let i = end - 1; i >= 0; i--) {
    const g = under(path[i]);
    if (g) (low = low ? { ...low, from: g } : { from: g, to: g, after: i * FIXED_DT, flown: [] }), (first = i);
    else if (low) break;
  }
  // (it meets a body before its middle is over his feet: the flames begin half a body sooner, on the same floor; with the 0.25 m of `body` that is all)
  if (low) {
    let i = first;
    const off = (q: number) => distXZ(path[q], path[first]);
    while (i > 0 && off(i) < BODY_SIZE.player.radius) i--;
    // (exactly so far: a bolt thrown hard from afar flies more than that in one step)
    const t = i < first ? Math.min(1, (BODY_SIZE.player.radius - off(i + 1)) / (off(i) - off(i + 1) || 1)) : 0;
    const n = path[Math.min(i + 1, first)];
    const c = { x: n.x + (path[i].x - n.x) * t, y: n.y + (path[i].y - n.y) * t, z: n.z + (path[i].z - n.z) * t };
    const w = waterAtNear(ctx.physics, c.x, c.z, near);
    const y = Math.max(ctx.physics.groundHeight(c.x, c.z, c.y).y, w?.surfaceY ?? -Infinity);
    low.flown = [...path.slice(first, end), way.at];
    if (Math.abs(y - low.from.y) < MARK.ledge) low = { ...low, from: { x: c.x, y, z: c.z }, flown: [c, ...path.slice(Math.min(i + 1, first), end), way.at] };
  }
  return { ...way, low, path: [...path.slice(0, end), way.at] };
}
function floorAt(ctx: SimContext, at: Vec3): Vec3 | null {
  const y = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5).y;
  return Math.abs(at.y - y) <= 1 ? { x: at.x, y, z: at.z } : null;
}
const RING_RAYS = 48;
/** s: the steps in which a way round him is reckoned (`round`), and how long he glides on after a spell */
const ROUND = 0.05;
const GLIDES = 0.25;
/** s: no middle bolt is longer on its way. */
const LONGEST = 1.9;
/** rad: a course within this of the way to him is one that leads to him. */
const HEADS = 0.5;
/** m from under him: a player this near who is on the move is taken for one who follows him. */
const UNDER = 1.5;
/** rad: the most the outer bolts of a fan go round from the middle one (from 5 m a run of a second takes the player 1.7 round him). */
const SIDEWAYS = 2.0;
/** m from him, over the ground: nearer than this no outer bolt comes down. */
const NEAR = 7;

/** One sorcerer's fire: what is warned, in the air, closing or burning. He owns it; it outlives a cast, never him. */
export class Fire {
  ring: Ring | null = null;
  cage: Cage | null = null;
  private readonly bolts = new Map<number, Bolt>();
  /** what his bolts have announced and not yet settled, by the bolt's id */
  private readonly spots = new Map<number, Spot>();
  /** for as long as a bolt flies: the mark that told of it, its disc's middle and where its streak begins (kept past the step that settles the tell) */
  private readonly marks = new Map<number, Mark>();
  /** the state of gates and doors his marks were last asked against (PhysicsWorld.dynamicVersion) */
  private solids = -1;
  /** the time of his last step (a bolt asks while it flies, without a context of its own) */
  private now = 0;
  private readonly patches = new Set<number>();

  constructor(private readonly ownerId: number) {}

  /** Bolts still flying or, into a cage, still to come; a ring warned or closing, a cage warned. (Not a cage that merely burns) */
  inAir(): boolean {
    for (const b of this.bolts.values()) if (b.alive() && !b.isStuck?.()) return true;
    return this.ring !== null || (this.cage !== null && this.cage.fans > 0);
  }
  /** Anything of his that can still act on the world (he does not sleep while it can). */
  live(): boolean {
    return this.inAir() || this.cage !== null || this.spots.size > 0 || this.patches.size > 0;
  }

  // ---- the fan
  /** Where a player who SPRINTS ROUND HIM with his eyes on him will be `t` s from now: his course keeps its angle to the line between them, and
   *  so turns by where the sorcerer is, who glides on from `from` to `hangs` as the spell leaves him. Null: he does no such thing. (Reckoned by
   *  the turn he had as it left, like a runner's, the middle bolt passed 0.9 m from him at 8 m: 5 of 12) */
  private round(at: Vec3, going: Vec3, turn: number, from: Vec3, hangs: Vec3, t: number): Vec3 | null {
    const v = Math.hypot(going.x, going.z);
    const l = Math.hypot(from.x - at.x, from.z - at.z);
    const off = Math.atan2(going.x, going.z) - Math.atan2(from.x - at.x, from.z - at.z);
    const across = v * Math.sin(off);
    const rate = across / Math.max(l, 1); // (rad/s his course turns if he does)
    if (Math.abs(across) < MOVE.runSpeed + 1 || Math.abs(turn + rate) > Math.abs(rate) / 2) return null;
    const p = { x: at.x, y: at.y, z: at.z };
    for (let s = 0; s < t; s += ROUND) {
      const k = Math.min(1, s / GLIDES);
      const e = k * (2 - k);
      const h = Math.atan2(from.x + (hangs.x - from.x) * e - p.x, from.z + (hangs.z - from.z) * e - p.z) + off;
      const step = v * Math.min(ROUND, t - s);
      p.x += Math.sin(h) * step;
      p.z += Math.cos(h) * step;
    }
    return p;
  }

  /** Where a player seen going `going`, his course turning by `turn` rad/s, will be in `t` s: running straight on is a
   *  line, circling the caster with the camera on him an arc. Fixed as the bolts leave: nothing homes. */
  ahead(at: Vec3, going: Vec3, turn: number, t: number): Vec3 {
    const v = Math.hypot(going.x, going.z);
    const h = Math.atan2(going.x, going.z);
    // (the middle of the arc's heading, and the chord it makes)
    const half = (turn * t) / 2;
    const chord = v * t * (Math.abs(half) > 1e-4 ? Math.sin(half) / half : 1);
    return { x: at.x + Math.sin(h + half) * chord, y: at.y, z: at.z + Math.cos(h + half) * chord };
  }
  /** s the last fan's middle bolt takes to where it was aimed. */
  flight = 0;
  /** … and the other two */
  lateFlight = 0;
  /** s a bolt from `from` would take to a player standing at `chest`. */
  flightTo(from: Vec3, chest: Vec3): number {
    const t = solveShot(from, chest, BOLT).flight;
    return SORCERER.close ? Math.max(t, CLOSE.flight) : t;
  }
  /** `glide`: m he himself will still be carried away from the player after they leave him; `hangs`: the place where he then hangs still. */
  castFan(ctx: SimContext, from: Vec3, chest: Vec3, going: Vec3, turn: number, deps: EnemyDeps, glide: number, hangs: Vec3, caged = false): Bolt[] {
    const F = SORCERER.fan;
    const aim = { x: chest.x, y: chest.y - F.low, z: chest.z };
    // (shut in by his fire a player goes neither round him nor at him: he runs along it)
    const round = (t: number) => (caged ? null : this.round(aim, going, turn, from, hangs, t));
    let shot = solveShot(from, aim, BOLT);
    // (a place farther off takes longer to reach: asked again with the longer flight, until it no longer changes. Three times was too few for
    // who runs straight away: from 8 to 10 m the bolt came down behind him, 0 of 18)
    for (let i = 0, was = -1; i < 40 && shot.reachable && shot.flight <= LONGEST && Math.abs(shot.flight - was) > 0.005; i++) {
      was = shot.flight;
      shot = solveShot(from, round(was) ?? this.ahead(aim, going, turn, was), BOLT);
    }
    this.flight = shot.flight;
    let flat = Math.hypot(shot.dir.x, shot.dir.z);
    let [speed, up, to] = [F.speed as number, shot.dir.y, { x: shot.dir.x, y: 0, z: shot.dir.z }];
    // (who runs straight away from him was led farther and farther, past what a bolt reaches: none came down, and the outer two went up
    // into the sky. A throw that would take longer than LONGEST is thrown harder, so that it takes just that)
    const long = shot.flight > LONGEST || !shot.reachable;
    if (SORCERER.close && (long || shot.flight < CLOSE.flight)) {
      // (too near: thrown so that it takes CLOSE.flight to where the player will then be)
      const t = long ? LONGEST : CLOSE.flight;
      // (who runs at him, `heads`, follows him round and is under the place where he comes to hang: the small turns that costs him are no
      // course of his. Reckoned as one, they sent the middle bolt 1.0 to 1.6 m past his side, and 38 of 53 fans missed)
      const gone = Math.hypot(going.x, going.z);
      const still = { x: hangs.x - aim.x, z: hangs.z - aim.z };
      const l0 = Math.hypot(still.x, still.z) || 1;
      // (judged by the way to where he comes to rest: with the player under him, or right behind him as he backs off, the way to where he is
      // now points anywhere)
      const heads = !caged && gone > 2 && (Math.hypot(from.x - aim.x, from.z - aim.z) < UNDER || going.x * still.x + going.z * still.z > Math.cos(HEADS) * gone * l0);
      const way = Math.min(gone * t, l0);
      const at = heads ? { x: aim.x + (still.x / l0) * way, y: aim.y, z: aim.z + (still.z / l0) * way } : (round(t) ?? this.ahead(aim, going, turn, t));
      this.flight = t;
      to = { x: at.x - from.x, y: 0, z: at.z - from.z };
      // (who runs at him is under him by then, where he has come to rest, and not past him)
      const l = Math.hypot(aim.x - from.x, aim.z - from.z) || 1;
      const u = { x: (aim.x - from.x) / l, z: (aim.z - from.z) / l };
      const short = Math.max(0, -glide - (to.x * u.x + to.z * u.z));
      if (!heads) to = { x: to.x + u.x * short, y: 0, z: to.z + u.z * short };
      [flat, speed, up] = [Math.hypot(to.x, to.z) / t, 1, (at.y - from.y) / t + (F.gravity * t) / 2];
    }
    // the other two, one to each side: as far round him as a run takes the player from where he can first change his course
    const late = Math.min(Math.max(F.late, this.flight + F.after), F.life - 0.1);
    const turns = this.ahead(aim, going, turn, F.react);
    const [ox, oz] = [turns.x - from.x, turns.z - from.z];
    const arc = MOVE.runSpeed * (late - F.react) - 0.35; // (0.35 m: he does not start at full speed)
    // (from near by never farther round than SIDEWAYS, and never nearer to him than NEAR: a roll takes a player who had run in to 4 or 5 m
    // beside him, and there they came down: 9 of 40 who had dodged 0.4 s after the throw were met by one)
    const far = Math.hypot(ox, oz) || 1;
    const wide = Math.min(arc / far, SIDEWAYS);
    // (who is already SPRINTING round him as they leave is met by the middle one if he goes on. On the side he goes to, the outer one is put as
    // far as his own pace takes him, not a runner's: there a late roll on the way he was going ended, 15 of 120)
    const pace = (going.x * oz - going.z * ox) / far; // (m/s round him; > 0 is the side of the last bolt)
    const swift = Math.abs(pace) > MOVE.runSpeed + 1 ? Math.min((Math.abs(pace) * (late - F.react) - 0.35) / far, Math.max(SIDEWAYS, wide)) : wide;
    const out0 = Math.max(Math.hypot(ox, oz), NEAR);
    this.lateFlight = late;
    const out: Bolt[] = [];
    const shots = Array.from({ length: F.bolts }, (_, i) => {
      const f = forwardFromYaw(i === 1 ? yawOf(to) : Math.atan2(ox, oz) + (i - 1) * ((i - 1) * pace > 0 ? swift : wide));
      const vel = i === 1
        ? { x: f.x * flat * speed, y: up * speed, z: f.z * flat * speed }
        : { x: (f.x * out0) / late, y: (aim.y - from.y) / late + (F.gravity * late) / 2, z: (f.z * out0) / late };
      const way = wayOf(ctx, from, vel);
      return { vel, way, steps: onSteps(ctx.physics, way.at, SORCERER.patch.wide) || (way.low !== null && onSteps(ctx.physics, way.low.from, SORCERER.patch.wide)) };
    });
    // (no flame of his lies on steps: the middle one would, and nothing leaves him; an outer one, and it stays behind)
    if (shots[1].steps) return out;
    for (const { vel, way, steps } of shots) {
      if (steps) continue;
      const b = throwShuriken(ctx, deps.shuriken, {
        kind: 'fireBolt',
        ownerId: this.ownerId,
        faction: 'enemy',
        pos: { ...from },
        vel,
        damage: F.damage,
        hitKind: 'enemyFire',
        radius: F.radius,
        gravity: F.gravity,
        flatTime: 0,
        life: F.life,
        // (THE USER'S RULE, "no flame means it is safe", held by construction: mark.ts)
        harms: (target: Actor) => {
          const m = this.marks.get(b.id);
          return m !== undefined && harms(ctx.physics, m, target.pos, this.now);
        },
      }) as Bolt;
      this.bolts.set(b.id, b);
      this.announce(ctx, b.id, way, hangs);
      out.push(b);
    }
    return out;
  }

  // ---- where the fan comes down. (The user: a small flame means it will burn right there, no flame means it is safe)
  /** As a bolt leaves him: the place where it will come down is announced, whatever is there. Where the ground takes no fire (water, a
   *  floor, beside a shrine, right under him, in his cage) the mark says so (`burns: false`): it is hit there, and nothing burns afterwards. */
  private announce(ctx: SimContext, bolt: number, l: Way, hangs: Vec3): void {
    const P = SORCERER.patch;
    const floor = l.down && l.surface === null ? floorAt(ctx, l.at) : null;
    const fire = floor && this.mayLie(floor, hangs) ? patchAllowed(ctx, floor) : null;
    // (high on a wall, or over an edge: it is marked where it is last low enough to touch who stands there; if it never is, at the wall's foot)
    // (one that ends high on a wall or in the air and was never that low touches nobody who stands: it has no mark, and so it harms nobody)
    if (l.surface === null && floor === null && l.low === null) return;
    const past = l.surface === null && floor === null && l.low !== null;
    const centre = fire ?? floor ?? (l.surface !== null ? l.at : past ? l.low!.to : { ...l.at, y: ctx.physics.groundHeight(l.at.x, l.at.z, l.at.y).y });
    const after = past ? l.low!.after : l.after;
    const streak = l.low !== null && distXZ(l.low.from, centre) > P.touch / 2;
    const mark: Mark = { a: centre, radius: fire ? P.radius : P.wide, ...(streak ? { b: l.low!.from, halfWidth: P.wide, flown: l.low!.flown } : {}), since: ctx.time, places: [] };
    mark.places = placesOf(ctx.physics, mark);
    if (!mark.places.length) return;
    const tellId = nextTellId(ctx, this.ownerId);
    this.spots.set(bolt, { tellId, centre, burns: fire !== null, surface: l.surface, past, lands: l.at, path: l.path, due: ctx.time + after, met: false });
    this.marks.set(bolt, mark);
    ctx.events.emit('groundTell', {
      ownerId: this.ownerId,
      kind: 'fireDisc',
      a: { ...centre },
      radius: fire ? P.radius : P.wide,
      ...(streak ? { b: l.low!.from, halfWidth: P.wide } : {}),
      places: mark.places,
      duration: after,
      dangerStart: after,
      ...(fire ? { hurtHeight: P.hurtHeight } : { burns: false as const }),
      startTime: ctx.time,
      tellId,
      litEvent: true,
    });
  }
  /** The bolt is down at its announced place: lit, its patch if the ground takes one, ended, in one step.
   *  Called off if the ground refuses the fire by now, or he hangs too near. */
  private lightSpot(ctx: SimContext, bolt: number): void {
    const s = this.spots.get(bolt);
    if (!s) return;
    if (s.burns && (!this.mayLie(s.centre) || !patchAllowed(ctx, s.centre))) return this.callOff(ctx, bolt);
    this.spots.delete(bolt);
    const tell = { ownerId: this.ownerId, tellId: s.tellId };
    ctx.events.emit('groundTellLit', { ...tell });
    if (s.burns) this.burn(ctx, s.centre);
    ctx.events.emit('groundTellEnd', { ...tell });
  }
  /** The announced place of `bolt`, if it has one, will not burn. */
  private callOff(ctx: SimContext, bolt: number): void {
    const s = this.spots.get(bolt);
    if (!s) return;
    this.spots.delete(bolt);
    ctx.events.emit('groundTellCancel', { ownerId: this.ownerId, tellId: s.tellId });
  }
  /** Bolts that are gone without having come down (cut, or their life spent) light nothing;
   *  those that were down before their time light their place when it is due. */
  private stepSpots(ctx: SimContext): void {
    this.now = ctx.time;
    for (const [id, b] of [...this.bolts]) {
      if (b.alive()) continue;
      this.bolts.delete(id);
      this.marks.delete(id);
      this.callOff(ctx, id);
    }
    // (a gate has shut, or opened: told at once, on the step on which it stands so)
    const v = ctx.physics.dynamicVersion();
    if (v !== this.solids) for (const id of this.spots.keys()) this.lessen(ctx, id);
    this.solids = v;
    for (const [id, s] of [...this.spots]) if ((s.met || s.surface !== null || s.past) && ctx.time >= s.due - SAME) this.lightSpot(ctx, id);
    // (over water it goes out on the surface, and never flies on down to the bed)
    for (const [id, b] of [...this.bolts]) {
      const { pos } = b.view();
      const w = ctx.physics.waterAt(pos.x, pos.z);
      if (!w || w.depth <= FIRE.waterDepth || pos.y > w.surfaceY || pos.y < w.surfaceY - w.depth) continue;
      this.bolts.delete(id);
      this.marks.delete(id);
      b.cut?.();
      this.callOff(ctx, id); // (not where it was to come down: its own place is lit by now)
    }
  }
  /** The places on which `bolt` can still harm somebody have become fewer: they are published anew, and his hit reads the same list. */
  private lessen(ctx: SimContext, bolt: number): void {
    const [s, m, b] = [this.spots.get(bolt)!, this.marks.get(bolt), this.bolts.get(bolt)];
    if (!m?.places.length || !b) return; // (spent already: a place that burns is lit when it is due)
    // where does its way end now? (a leaf a little before its landing place: the place burns all the same, onImpact, so its flames are true. Where nothing
    // burns nothing comes behind the leaf at all)
    const short = s.burns ? SORCERER.patch.astray : 0.05;
    let stops: Vec3 | null = null;
    let from = b.view().pos;
    for (let i = Math.max(1, Math.floor((ctx.time - m.since) / FIXED_DT + 1e-3) + 1); i < s.path.length && !stops; from = s.path[i++]) {
      const h = ctx.physics.raycast(from, s.path[i]);
      if (h && dist3(h.point, s.lands) > short) stops = { ...h.point };
    }
    const places = fewer(ctx.physics, m, stops);
    if (places.length === m.places.length) return;
    m.places = places;
    ctx.events.emit('groundTellPlaces', { ownerId: this.ownerId, tellId: s.tellId, places });
  }
  /** A projectile came to rest: one of his bolts lights the place it announced, and no other. */
  onImpact(ctx: SimContext, id: number, at: Vec3, onEntity: boolean): void {
    const b = this.bolts.get(id);
    if (!b) return;
    this.bolts.delete(id);
    this.marks.delete(id);
    b.cut?.(); // (a flame does not stay stuck in the ground like an arrow)
    const s = this.spots.get(id);
    if (!s) return;
    if (!onEntity && dist3(at, s.lands) > SORCERER.patch.astray) this.callOff(ctx, id);
    // (spent on somebody: where nothing takes fire nothing is to come any more, and its flames go)
    else if (onEntity && !s.burns && ctx.time < s.due - SAME) this.callOff(ctx, id);
    else if (ctx.time < s.due - SAME) s.met = true; // (it would still be in the air: stepSpots lights the place in time, never sooner)
    else this.lightSpot(ctx, id);
  }

  // ---- the ring
  /** Warn the ring on the ground at `centre`: its place is fixed from here, it lights `warn` s later (light()). */
  warnRing(ctx: SimContext, centre: Vec3, warn: number): void {
    const R = SORCERER.ring;
    const from = { x: centre.x, y: centre.y + 1, z: centre.z };
    const reach: number[] = [];
    for (let i = 0; i < RING_RAYS; i++) {
      const a = (2 * Math.PI * i) / RING_RAYS;
      const x = centre.x + Math.cos(a) * R.outer;
      const z = centre.z + Math.sin(a) * R.outer;
      const h = ctx.physics.raycast(from, { x, y: ctx.physics.terrainHeight(x, z) + 1, z });
      // (and only as far as the ground stays where feetTouch lets it burn: no flame is shown on a slope where nothing hurts)
      let to = h ? h.t * R.outer : R.outer;
      for (let d = 0, last = false; !last; ) {
        const q = Math.min(d + 0.1, to);
        last = q >= to;
        const t = ctx.physics.terrainHeight(centre.x + Math.cos(a) * q, centre.z + Math.sin(a) * q);
        if (t < centre.y - FIRE.below || t > centre.y + FIRE.height) {
          to = d;
          break;
        }
        d = q;
      }
      reach.push(to);
    }
    const tellId = nextTellId(ctx, this.ownerId);
    this.ring = { centre: { ...centre }, tellId, reach, litAt: null, hit: new Set() };
    ctx.events.emit('groundTell', { ownerId: this.ownerId, kind: 'fireRing', a: { ...centre }, radius: R.outer, halfWidth: RING_HALF, reach, duration: warn + R.closeTime, dangerStart: warn, hurtHeight: SORCERER.patch.hurtHeight, startTime: ctx.time, tellId, litEvent: true });
  }
  light(ctx: SimContext): void {
    if (!this.ring || this.ring.litAt !== null) return;
    this.ring.litAt = ctx.time;
    ctx.events.emit('groundTellLit', { ownerId: this.ownerId, tellId: this.ring.tellId });
  }
  /** Drop the ring: a warning is cancelled, a lit one ended (each tell is settled exactly once). */
  dropRing(ctx: SimContext): void {
    const r = this.ring;
    if (!r) return;
    this.ring = null;
    ctx.events.emit(r.litAt === null ? 'groundTellCancel' : 'groundTellEnd', { ownerId: this.ownerId, tellId: r.tellId });
  }
  /** The flame's radius now (its full size while it is only a warning). */
  ringRadius(now: number): number {
    if (!this.ring) return 0;
    const t = this.ring.litAt === null ? 0 : now - this.ring.litAt;
    return Math.max(0, SORCERER.ring.outer * (1 - t / SORCERER.ring.closeTime));
  }
  private reachAt(r: Ring, p: Vec3): number {
    const n = r.reach.length;
    const f = (((Math.atan2(p.z - r.centre.z, p.x - r.centre.x) / (2 * Math.PI)) * n) + n) % n;
    const i = Math.floor(f) % n;
    return Math.min(r.reach[i], r.reach[(i + 1) % n]);
  }
  private stepRing(ctx: SimContext): void {
    const r = this.ring;
    if (!r || r.litAt === null) return;
    const now = this.ringRadius(ctx.time);
    for (const a of ctx.actors.filter(hostileTo('enemy'))) {
      if (r.hit.has(a.id) || !this.feetTouch(ctx, r, a, now)) continue;
      r.hit.add(a.id);
      deliverHit(ctx, a, makeHit({ id: this.ownerId, pos: r.centre }, a, { kind: 'enemyFire', damage: SORCERER.ring.damage, knockback: SORCERER.ring.knockback, from: r.centre }));
      if (this.ring !== r) return; // (his death stands everything down)
    }
    if (ctx.time + 1e-9 >= r.litAt + SORCERER.ring.closeTime) {
      this.dropRing(ctx);
      this.ignite(ctx, r.centre);
    }
  }
  /** The centre of his feet inside the published band, inside its reach, and low: a jump clears it. */
  private feetTouch(ctx: SimContext, r: Ring, a: Actor, now: number): boolean {
    const d = distXZ(a.pos, r.centre);
    const reach = this.reachAt(r, a.pos) + 1e-6;
    // (`now`: beside a wall the flame is not there before the ring has closed to it, however near he stands)
    if (Math.abs(d - now) > RING_HALF || now > reach || d > reach || wet(ctx, a.pos)) return false;
    const t = ctx.physics.terrainHeight(a.pos.x, a.pos.z);
    return a.pos.y - t <= SORCERER.patch.hurtHeight + 1e-6 && t >= r.centre.y - FIRE.below && t <= r.centre.y + FIRE.height;
  }

  // ---- the cage
  /** (set by its owner) is this place closed to the player: off a battle's ground? */
  shut: (at: Vec3) => boolean = () => false;
  /** (set by its owner) has somebody else announced fire that lies within `r` m of `c` and is not over by the time `until`? */
  announced: (c: Vec3, r: number, until: number) => boolean = () => false;
  /** THE GROUND IT ASKS ABOUT, in squares of SORCERER.cage.ground.step m: the height of each if it is bare ground a player can stand on, else null. Kept
   *  for a moment, or a circle that goes along would ask 500 of them anew on every step. */
  private readonly squares = new Map<number, number | null>();
  private squaresAt = -Infinity;
  private squaresOf = -1;
  /** The square `i` / `j`: no solid in it or over it as high as the fire, no water, no hazard, not off the battle's ground. */
  private square(ctx: SimContext, i: number, j: number): number | null {
    const key = (i + 1e4) * 4e4 + j + 1e4;
    const known = this.squares.get(key);
    if (known !== undefined) return known;
    const C = SORCERER.cage;
    const ph = ctx.physics;
    const [x, z, r] = [i * C.ground.step, j * C.ground.step, C.ground.step / 2];
    const p = { x, y: ph.terrainHeight(x, z), z };
    const solid = () => ph.groundHeight(x, z, p.y + 0.5).solid !== null || ph.querySolids({ min: { x: x - r, y: p.y + 0.05, z: z - r }, max: { x: x + r, y: p.y + C.hurtHeight, z: z + r } }).length > 0;
    const bare = (ph.waterAt(x, z)?.depth ?? 0) <= 0.05 && !wet(ctx, p) && !hazardAt(ph, p) && !this.shut(p) && !solid();
    this.squares.set(key, bare ? p.y : null);
    return bare ? p.y : null;
  }
  /** Where its middle belongs for a player at `at` who goes `going`: ahead of him, as far as he comes while it lies still. */
  cageAt(ctx: SimContext, at: Vec3, going: { x: number; z: number }, turn = 0): Vec3 {
    const C = SORCERER.cage;
    const v = Math.max(Math.hypot(going.x, going.z), 1e-6);
    const t = Math.min(C.lies, C.radius / v);
    // (one who runs round him runs a curve: led straight on, a sprinter was outside as it rose, 20 of 20. `going` is smoothed and lags behind his turn)
    const h = Math.atan2(going.x, going.z) + turn * C.ease;
    const p = this.ahead(at, { x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }, turn, t);
    const [x, z] = [p.x, p.z];
    return { x, y: ctx.physics.terrainHeight(x, z), z };
  }
  /** MAY IT STAND round `c`, to rise in `rises` s? All of it and all its inside bare ground without a step, no other fire, no shrine near it, no glade; and
   *  outside the rim the same ground nearly all round: who rolls out rolls neither off an edge nor into a wall. Doubtful means no. */
  cageStands(ctx: SimContext, c: Vec3, rises: number): boolean {
    const C = SORCERER.cage;
    const G = C.ground;
    const rim = C.radius + CAGE_HALF;
    if (nearShrine(ctx.level, c, rim + G.shrine) || inGlade(ctx.level, c, rim)) return false;
    // (a patch of the last fan that is out by then does not count)
    if (this.ring || this.announced(c, rim + G.out, ctx.time + rises)) return false;
    if (fireField(ctx.physics).views().some((q) => q.duration - q.age > rises && distXZ(q.pos, c) < q.radius + rim + G.out)) return false;
    const v = ctx.physics.dynamicVersion();
    if (v !== this.squaresOf || ctx.time - this.squaresAt > 0.5 || ctx.time < this.squaresAt) {
      this.squares.clear();
      [this.squaresOf, this.squaresAt] = [v, ctx.time];
    }
    // (one square past the rim: an edge that begins between two of them is not missed)
    const within = (i: number, j: number) => Math.hypot(i * G.step - c.x, j * G.step - c.z) <= rim + G.step;
    const level = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= G.drop;
    const n = Math.ceil(rim / G.step) + 1;
    const [ci, cj] = [Math.round(c.x / G.step), Math.round(c.z / G.step)];
    for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
      if (!within(i, j)) continue;
      const y = this.square(ctx, i, j);
      if (y === null) return false;
      if ((within(i - 1, j) && !level(y, this.square(ctx, i - 1, j))) || (within(i, j - 1) && !level(y, this.square(ctx, i, j - 1)))) return false;
    }
    let shut = 0;
    for (let b = 0; b < G.bearings; b++) {
      const f = forwardFromYaw((b / G.bearings) * 2 * Math.PI);
      const on = (d: number) => this.square(ctx, Math.round((c.x + f.x * d) / G.step), Math.round((c.z + f.z * d) / G.step));
      let open = true;
      for (let d = 0; open && d < G.out - 1e-6; d += G.step) open = level(on(rim + d), on(rim + Math.min(d + G.step, G.out)));
      if (!open) shut++;
    }
    return shut <= G.shut * G.bearings;
  }
  /** Small flames along the circle round `centre`: it rises `warn` s later (lightCage()). Until then it cannot hurt. */
  warnCage(ctx: SimContext, centre: Vec3, warn: number): void {
    const C = SORCERER.cage;
    const tellId = nextTellId(ctx, this.ownerId);
    this.cage = { centre: { ...centre }, tellId, litAt: null, lies: false, fans: C.fans.most, sides: new Map(), burned: new Map() };
    ctx.events.emit('groundTell', { ownerId: this.ownerId, kind: 'fireCage', a: { ...centre }, radius: C.radius, halfWidth: CAGE_HALF, duration: warn + C.stands, dangerStart: warn, hurtHeight: C.hurtHeight, startTime: ctx.time, tellId, litEvent: true });
  }
  /** It goes along with him: told on every step on which its middle has moved. */
  moveCage(ctx: SimContext, to: Vec3): void {
    const c = this.cage;
    if (!c || c.litAt !== null || dist3(c.centre, to) < 1e-6) return;
    c.centre = { ...to };
    ctx.events.emit('groundTellMove', { ownerId: this.ownerId, tellId: c.tellId, a: { ...to } });
  }
  /** It rises, if it may still stand there (asked of the ground itself); false: it may not, and nothing has been told yet. */
  lightCage(ctx: SimContext): boolean {
    const c = this.cage;
    this.squares.clear();
    if (!c || !this.cageStands(ctx, c.centre, 0)) return false;
    c.litAt = ctx.time;
    ctx.events.emit('groundTellLit', { ownerId: this.ownerId, tellId: c.tellId });
    return true;
  }
  /** The cage is gone: a warning is cancelled, a burning one ended (each tell is settled exactly once). */
  dropCage(ctx: SimContext): void {
    const c = this.cage;
    if (!c) return;
    this.cage = null;
    ctx.events.emit(c.litAt === null ? 'groundTellCancel' : 'groundTellEnd', { ownerId: this.ownerId, tellId: c.tellId });
  }
  /** His cast is broken: a cage that is only warned is taken back; one that burns burns on, and its fans stay with him. */
  breakCage(ctx: SimContext): void {
    if (this.cage?.litAt === null) this.dropCage(ctx);
    else if (this.cage) this.cage.fans = 0;
  }
  private stepCage(ctx: SimContext): void {
    const c = this.cage;
    if (!c || c.litAt === null) return;
    const C = SORCERER.cage;
    for (const a of ctx.actors.filter(hostileTo('enemy'))) {
      const d = distXZ(a.pos, c.centre);
      const now = d < C.radius ? -1 : 1;
      if (Math.abs(d - C.radius) > CAGE_HALF) {
        c.sides.set(a.id, now);
        continue;
      }
      if (a.pos.y - ctx.physics.terrainHeight(a.pos.x, a.pos.z) > C.hurtHeight + 1e-6) continue;
      const out = d > 1e-6 ? { x: (a.pos.x - c.centre.x) / d, z: (a.pos.z - c.centre.z) / d } : { x: 0, z: 1 };
      const n = { x: c.centre.x + out.x * C.radius, y: 0, z: c.centre.z + out.z * C.radius };
      n.y = ctx.physics.terrainHeight(n.x, n.z);
      // (nobody is burned round a corner: a gate may have shut since it rose)
      if (!ctx.physics.lineOfSight({ x: n.x, y: n.y + 1, z: n.z }, { x: a.pos.x, y: a.pos.y + 1, z: a.pos.z })) continue;
      // (back to the side he came from; whom it caught as it rose, to the side he is on)
      const side = c.sides.get(a.id) ?? now;
      const hit = makeHit({ id: this.ownerId, pos: n }, a, { kind: 'enemyFire', damage: C.damage, knockback: C.knockback, from: { x: a.pos.x - out.x * side, y: a.pos.y, z: a.pos.z - out.z * side } });
      // (between two burns it is only asked whether he would be hit: one who rolls or phases goes through)
      const burns = ctx.time - (c.burned.get(a.id) ?? -Infinity) >= C.every;
      const res = deliverHit(ctx, a, burns ? hit : ({ ...hit, conditional: true } as typeof hit));
      if (this.cage !== c) return; // (his death stands everything down)
      if (res.applied) c.burned.set(a.id, ctx.time);
      else if ((res.withheld || res.evadedBy === 'mercy') && !isPhased(a)) {
        // IT HOLDS HIM all the same: thrown back once and safe for a moment after the hit, a player who only ran on was out of it for one heart, 20 of 20
        // (the deeper he is in it, the harder: at one speed he shook at its edge. On a wall, a ledge or being set back he is his own motor's)
        const into = -side * (a.vel.x * out.x + a.vel.z * out.z);
        const deep = side < 0 ? d - (C.radius - CAGE_HALF) : C.radius + CAGE_HALF - d;
        const back = into + Math.min(C.back, C.holds * deep);
        const v = a.view();
        if (into > 0 && v.anim === 'slide') a.vel.x = a.vel.z = 0; // (a slide keeps only how fast he is and points it forward again: pushed back he slid on through. Stopped, it ends)
        else if (back > 0 && v.wallNormal === null && v.climbDir === null) {
          a.vel.x += side * out.x * back;
          a.vel.z += side * out.z * back;
        }
      }
    }
    if (ctx.time + 1e-9 >= c.litAt + C.stands) this.dropCage(ctx);
  }

  // ---- burning ground
  /** (set by his owner) holds a burn tick back while a squad-mate's blow is about to land */
  admit: (ctx: SimContext, victim: Actor) => boolean = () => true;
  /** (set by his owner) may the ground at `at` burn while he hangs at `hangs` (absent: where he is now)? */
  mayBurn: (at: Vec3, hangs?: Vec3) => boolean = () => true;
  /** … and never in his cage, nor right outside it, where who rolls out comes to stand. */
  private mayLie(at: Vec3, hangs?: Vec3): boolean {
    const C = SORCERER.cage;
    return (!this.cage || distXZ(at, this.cage.centre) >= C.radius + CAGE_HALF + C.ground.out + SORCERER.patch.radius) && this.mayBurn(at, hangs);
  }
  /** The middle of a closed ring: the ring itself announced that place. */
  private ignite(ctx: SimContext, at: Vec3): void {
    const g = this.mayLie(at) ? patchAllowed(ctx, at) : null;
    if (g) this.burn(ctx, g);
  }
  private burn(ctx: SimContext, g: Vec3): void {
    const P = SORCERER.patch;
    const id = fireField(ctx.physics).ignite(ctx, { ownerId: this.ownerId, faction: 'enemy', pos: g, radius: P.radius, duration: P.burn, hitKind: 'enemyFire', grace: P.grace, hurtHeight: P.hurtHeight, wallBlocks: true, admit: (c, v) => this.admit(c, v) });
    if (id !== null) this.patches.add(id);
  }
  onZoneEnd(id: number): void {
    this.patches.delete(id);
  }

  /** Every step, alive or dead: the ring closes, the cage stands, the ground burns. */
  update(ctx: SimContext): void {
    this.stepSpots(ctx);
    this.stepRing(ctx);
    this.stepCage(ctx);
    if (this.patches.size) fireField(ctx.physics).update(ctx);
  }
  /** His bolts are taken out of the air, and with them everything they announced. */
  cutBolts(ctx: SimContext): void {
    for (const b of this.bolts.values()) if (b.alive()) b.cut?.();
    this.bolts.clear();
    this.marks.clear();
    for (const id of [...this.spots.keys()]) this.callOff(ctx, id);
  }
  /** Everything of his out at once (he is removed, or the player fell). */
  clear(ctx: SimContext): void {
    this.dropRing(ctx);
    this.dropCage(ctx);
    this.cutBolts(ctx);
    for (const id of [...this.patches]) fireField(ctx.physics).quench(ctx, id);
    this.patches.clear();
  }
}
