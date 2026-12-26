// THE SORCERER's numbers and spells: NINE FIREBALLS in three threes that turn after the player (fire.ts), at half his health a RAIN of twenty-four out of
// the sky, a small closing RING, and THE CAGE. Written from the contract's text (groundTell / fireZone) and the shared fire field; nothing of the Dragon Empress's is used.
// Where his fire may lie is decided here (`patchAllowed`), so a level author cannot make it unfair by placement alone.
import type { Actor, GameEvents, InputState, Level, RainMarkView, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, dist3, distXZ, forwardFromYaw, type Rng } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { Fireballs, hurtBy, layRain, lightPatch, type Ball, type Rain, type Storm, type Volley } from './fire';
import { nextTellId } from '../boss/groundTells';
import { hazardAt } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { isPhased } from '../shared/perception';
import { fireReachFrom } from '../shared/firepath';
import { hostileTo } from '../shared/hitbox';
import { inShrineQuiet } from '../shared/shrineQuiet';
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
  charge: 1.7, // the tell, of the nine and of the ring and the cage too (1.2 while he threw three)
  release: 0.35, // the casting pose
  rest: 3.0, // s at least from the release of a cast to the next charge; he flies on meanwhile, and a warp ends it at once (but never `fan.pace`)
  early: false as boolean, // OFF, kept for his next version (the Captain): his first charge begins while he is still rising, as soon as he has seen somebody
  ready: 0.3, // s from noticing the player to his first charge at the soonest (1.0: alone, a player with nothing but his sword felled him before a spell in 30 of 40 fights)
  // --- struck ---
  warp: { on: true as boolean, perCast: 1 as number }, // THE FLAG (the user: "He should warp before getting hit and can only be hit while mid cast with a shuriken"): true = outside a cast he is gone before anything lands and casts again where he arrives, mid-cast only a shuriken lands and the spell goes on (sorcerer.ts `evades`; the warp's own numbers: warp.ts); false = he takes every blow, as before (reel, shaken, CLOSE.staff.light / shuriken)
  reel: 0.55, // s thrown about in the air by any hit (it breaks a charge) …
  reelHard: 0.9, // … by a heavy one
  shaken: 2.0, // s at least from a hit to his next charge
  shove: 6, // m/s
  // --- spells ---
  // THE FIREBALLS, his ordinary spell (castPattern 'bolts'): `threes` times three, one after the other, each at where the player then stands. Nothing is
  // marked on the ground: the ball in flight is the warning (fire.ts)
  fan: {
    balls: 3, // in a three
    apart: 0.15, // s from one to the next
    threes: 3, // nine balls (the user; it was four threes, twelve)
    every: 0.35, // s from the last ball of a three to the first of the next (from first to first they would run into each other: a three takes 0.3)
    caged: 2, // threes into his ring of fire, while it holds the player: six balls, never nine
    pace: 2.5, // s at least from the last ball that leaves him to his next charge, a warp or not
    speed: 14, // m/s over the ground
    turn: (18 * Math.PI) / 180, // rad/s at most, after the player …
    straight: 3, // … and never again once it has been this near to him (m, over the ground)
    chest: 1.0, // m over his feet: where it is thrown to
    sink: { least: 2, most: 6 }, // m/s downward, fixed at the throw
    life: 2.6, // s: then it is gone, without a patch
    // m over the ground: nobody nearer is thrown at; he flies off first, and throws from where he arrives. (The Lead's 8.5 m are 0.6 s to the player's
    // MIDDLE. A ball touches him 0.6 m before that, and flies in the very step it leaves: from 8.5 m it is on him after 0.55 s, and by CLOSE.flight it
    // could never hurt one who stands. So this is where CLOSE.flight s are really kept)
    near: 9.3,
    radius: 0.25,
    damage: 1, // and one heart for a whole three, however many meet him
  },
  // what ONE CAST of fireballs may cost him, the nine or the rain, its flames on the ground included: hearts at most, and s at least from one to the next
  hurts: { hearts: 2, apart: 0.8 },
  // THE STORM (castPattern 'fan'), at `under` of his health or less: A RAIN OUT OF THE SKY, after a longer warning. His first cast there, then every third at
  // most; never while a ring or a cage stands, never at a player under a roof, never where more than `among` of his battle live
  storm: {
    under: 0.5,
    longer: 0.5, // s of warning more than `charge`: 2.2
    pause: 2, // other casts at least between two of them
    among: 3, // living members of his battle, himself counted
    balls: 16, // Captain/Lead 405b3c8f (Way A): 16 fireballs, >= 5 m apart, 4 near in 5.8..6.5 m
    climb: 1.2, // s from the first ball that leaves him until all of them hang …
    leaves: 0.7, // … s of it in which they leave him, one after the other …
    rises: 0.45, // … and s that the last of them has at least to climb in, also when a warp has held it up
    height: 14, // m over the ground, where they hang
    hang: 0.8, // s they stand still there, straight over the places where they will come down: that is the warning
    fall: 9, // m/s, straight down
    eights: 3, // they fall in so many parts …
    every: 0.4, // … s apart
    soonest: 1.5, // s after they stopped climbing, before which none hurts anybody (on level ground none is down before 2.3)
    within: 20, // m from the player: all of them
    near: { many: 4, within: 6.5, from: 5.8, sway: 0.07 }, // so many within so many m of him, besides the one over him; laid evenly round him, from `from` m on, give or take `sway` rad
    apart: 5.0, // m between any two spots: 2.60 m of free ground between burning patches (body 0.80 m + 0.90 m spare each side; Captain/Lead 405b3c8f)
    settle: 0.25, // s before they hang from which no light looks for a new spot
    tries: 60, // at random for one spot, before it is given up
    life: 10, // s, longer than any of them flies
  },
  room: { most: 2, flies: 0.6 }, // s he looks for room for a throw, all in all, before he gives it up; and for how long of it by flying: then he goes in smoke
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
    fans: { most: 1, first: 0.5, every: 2.2 }, // how many throws (of `fan.caged` threes each); s from the rise to the first, and from one to the next
    turn: 4, // rad/s: the sharpest curve he believes of a player inside (along the fire at a run it is about 2.7)
    again: 8, // s at least from the fall of one to the warning of the next
    moves: 3, // m/s: nobody slower than this as it begins
    near: 6, // m over the ground: nobody nearer to him than this gets it (he is about to strike) …
    heads: Math.PI / 4, // … rad: nor anybody whose course is nearer than this to the way to him: he comes AT him
    runs: { still: 1.0, faster: 6, sway: 0.25, turn: 1.6 }, // a steady course: s it has lasted, m/s, rad it may stray from an even curve, and the rad/s of the sharpest (a sprint round him at 8 m)
    patch: { still: 2.0, within: 4.5, goes: 4 }, // one patch of ground: s, m from its middle, and the m he has gone on it in that time (he moves)
    ground: { step: 0.5, drop: 0.75, out: 1.5, bearings: 32, shut: 0.25, shrine: 15 }, // m from one place asked to the next, and the most the second lies higher or lower; m of the same ground outside the rim, asked on so many bearings, of which at most this share may lack it; m from its fire to a shrine
  },
  patch: {
    radius: 1.2, // m
    burn: 3.0, // s, the first `grace` of them a warning
    grace: 0.5,
    damage: 1,
    every: 1.5, // s from one heart to the next for who stays in it
    apart: 1.5, // m from the middle of any other flames: nearer, a ball only goes out
    most: 24, // burning at once: the oldest goes out for the next
    crowd: { over: 4, most: 6 }, // … and at most so many of his where more than `over` members of his battle live
    hurtHeight: 0.6,
    wide: 0.6, touch: 0.85, astray: 0.4, // (of the older bolts, whose landing places were marked: only tests still read them)
  },
  // --- fairness ---
  shotSpacing: 0.8, // s between his fire's arrival and a squad-mate's shot (the squad's shot book)
  turnTail: 2.0, // s after a cast that he still holds his archer's turn
  screenEdge: 0.96, // the fan starts only while his whole figure is inside this part of the player's screen …
  figure: { top: 2.1, half: 0.8 }, // … m: to the tip of his hat, and to each side as far as his charging hand and its flame
  shrineClear: 3, // m from a shrine to the edge of his burning ground
  passWidth: 1.5, // m of open ground that must stay beside a patch
} as const;

/** HOW HE MOVES WHILE SORCERER.close IS TRUE. After a spell he neither hangs still nor charges anything: he is free at once. */
export const CLOSE = {
  keepMin: 8, // m (over the ground) he likes to keep from the player, a little more than SORCERER.fan.near, or he could not throw: nearer, he gives ground …
  keepMax: 12, // … farther, he comes closer
  give: { speed: 5.1, far: 4, hold: 1.0, charging: 8.0 }, // giving ground. m/s: 60 % of the player's run (8.5), so a runner gains on him; m at a time; s he then stays where he is. While he charges: m/s, still slower than a runner, and without a stop, or a player who only runs would never see a spell
  // still: s after a spell that he hangs still: none any more (the user wants no recharge). The rest only with SORCERER.warp off: a light blow or a
  // shuriken sets a warning back (s), together never more than `most` in one charge; a heavy stroke or Ink Fire breaks it
  staff: { still: 1.9, light: 0.6, shuriken: 0.3, most: 1.2 },
  // a player who has been this near (m) for this long (s) without a break: he leaves him in one dash (m, m/s), once in `every` s
  leave: { within: 4, after: 0.15, reach: 9, speed: 18, every: 5 },
  flight: 0.6, // s: a fireball that has flown for less harms nobody
  clean: 3, // m round the place he hangs over in which his fire leaves no burning ground
  afterDash: 0.3, // s from the end of his dash to his next charge at the soonest: its warning is seen whole from where he stops
} as const;

/** By the names of CharacterView.castPattern. 'bolts': the nine fireballs; 'fan': the rain. */
export type Spell = 'bolts' | 'fan' | 'ring' | 'cage';
/** s of warning before a spell leaves him. */
export const warningOf = (q: Spell | null): number => SORCERER.charge + (q === 'fan' ? SORCERER.storm.longer : 0);
/** s from the first to the last ball of `threes` volleys. */
export const throwsFor = (threes: number): number => threes * (SORCERER.fan.balls - 1) * SORCERER.fan.apart + (threes - 1) * SORCERER.fan.every;
/** s from the first ball of a rain that leaves him until the first of them can touch a player on the ground, and until the last is down. */
export const RAIN_LANDS = {
  from: SORCERER.storm.climb + SORCERER.storm.hang + (SORCERER.storm.height - 2) / SORCERER.storm.fall,
  to: SORCERER.storm.climb + SORCERER.storm.hang + (SORCERER.storm.eights - 1) * SORCERER.storm.every + SORCERER.storm.height / SORCERER.storm.fall,
} as const;
/** Is there a roof, or anything else that is solid, over a player at `P`, lower than a rain hangs? */
export const roofOver = (ctx: SimContext, P: Vec3): boolean => !!ctx.physics.raycast({ x: P.x, y: P.y + 1, z: P.z }, { x: P.x, y: P.y + SORCERER.storm.height, z: P.z })?.solid;
/** A feet centre this far past the flame still counts as touched: published in the ring's half-width. */
const FEET_REACH = 0.3;
export const RING_HALF = SORCERER.ring.thickness / 2 + FEET_REACH;
/** … and in the cage's: a feet centre this near to its circle is in the fire. */
export const CAGE_HALF = SORCERER.cage.half + FEET_REACH;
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
/** Is `p` within `r` m of a resume shrine (the archers' height band `dy`)? One that names its own quiet: in its boxes, whatever `r` is. */
export function nearShrine(level: Level, p: Vec3, r: number, dy = Infinity): boolean {
  return inShrineQuiet(level, p, r, dy);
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

/** The floor just under `at`, bare ground or a solid a body can stand on; null: there is none. */
export function floorUnder(physics: PhysicsWorld, at: Vec3): Vec3 | null {
  const g = physics.groundHeight(at.x, at.z, at.y + 0.3);
  return Math.abs(g.y - at.y) <= 0.3 && !g.solid?.slideTop ? { x: at.x, y: g.y, z: at.z } : null;
}
/** May his burning ground be lit at `at`? Dry, no hazard, clear of shrines and glades, a way left; on bare terrain, or with `floors` on a solid floor too,
 *  but never on steps. */
export function patchAllowed(ctx: SimContext, at: Vec3, floors = false): Vec3 | null {
  const r = SORCERER.patch.radius;
  const g = floors ? floorUnder(ctx.physics, at) : terrainUnder(ctx.physics, at);
  if (floors && g && onSteps(ctx.physics, g, r)) return null;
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
const RING_RAYS = 48;

/** One sorcerer's fire: what is warned, in the air, closing or burning. He owns it; it outlives a cast, never him. */
export class Fire {
  ring: Ring | null = null;
  cage: Cage | null = null;
  private readonly balls: Fireballs;
  /** a cast's flames are about to burn somebody: the hit that follows at once counts for it */
  private asking: Storm | null = null;
  private readonly patches = new Set<number>();

  constructor(private readonly ownerId: number) {
    this.balls = new Fireballs(ownerId, (ctx, at, storm) => this.ignite(ctx, at, storm));
  }

  /** Fireballs still flying or, into a cage, still to come; a ring warned or closing, a cage warned. (Not a cage that merely burns) */
  inAir(): boolean {
    return this.balls.inAir() || this.ring !== null || (this.cage !== null && this.cage.fans > 0);
  }
  /** True while any ball can still hit P, or a ring/cage fan is active (Lead 82d987bf #1). */
  canStillHit(P: Vec3 | null): boolean {
    return this.balls.canStillHit(P) || this.ring !== null || (this.cage !== null && this.cage.fans > 0);
  }
  /** Anything of his that can still act on the world (he does not sleep while it can). */
  live(): boolean {
    return this.inAir() || this.cage !== null || this.patches.size > 0;
  }

  /** Where a player seen going `going`, his course turning by `turn` rad/s, will be in `t` s: running straight on is a
   *  line, circling the caster with the camera on him an arc. */
  ahead(at: Vec3, going: Vec3, turn: number, t: number): Vec3 {
    const v = Math.hypot(going.x, going.z);
    const h = Math.atan2(going.x, going.z);
    // (the middle of the arc's heading, and the chord it makes)
    const half = (turn * t) / 2;
    const chord = v * t * (Math.abs(half) > 1e-4 ? Math.sin(half) / half : 1);
    return { x: at.x + Math.sin(h + half) * chord, y: at.y, z: at.z + Math.cos(h + half) * chord };
  }

  // ---- the fireballs
  /** s a ball from `from` takes to a player standing at `at`. */
  flightTo(from: Vec3, at: Vec3): number {
    return Math.max(distXZ(from, at) / SORCERER.fan.speed, CLOSE.flight);
  }
  /** One ball of `volley` from `from`, at a player whose feet are at `at`. */
  throwBall(ctx: SimContext, deps: EnemyDeps, from: Vec3, at: Vec3, volley: Volley): Ball {
    return this.balls.throwAt(ctx, deps, from, at, volley);
  }
  /** A rain over a player at `at`: laid out here, thrown ball by ball (`throwRain`), and from then on on its own, whatever becomes of him. */
  layRain(ctx: SimContext, at: Vec3, rng: Rng): Rain {
    return layRain(ctx, at, (c, x, z, near) => this.rainGround(c, x, z, near), rng);
  }
  throwRain(ctx: SimContext, deps: EnemyDeps, from: Vec3, rain: Rain): Ball {
    return this.balls.throwRain(ctx, deps, from, rain);
  }
  /** Where the lights that hang or fall now will come down (CharacterView.rainMarks); the same array every time. */
  rainMarks(): readonly RainMarkView[] {
    return this.balls.marks();
  }
  /** (set by its owner) does this place belong to his own ground? */
  his: (at: Vec3) => boolean = () => true;
  /** Set when posted on a walkable high built floor (e.g. Watch gallery); null on terrain. */
  deckY: number | null = null;
  /** The ground at x / z if a light may come down there: dry, no hazard, clear of shrines and glades, inside a battle's edge; far from the player only on
   *  his own ground. (A roof over it does not matter: the light goes out on it) */
  private rainGround(ctx: SimContext, x: number, z: number, near: boolean): Vec3 | null {
    const b = ctx.level.bounds;
    if (x <= b.min.x || x >= b.max.x || z <= b.min.z || z >= b.max.z) return null;
    const y = this.deckY !== null ? ctx.physics.groundHeight(x, z, this.deckY + 2.5).y : ctx.physics.terrainHeight(x, z);
    if (this.deckY !== null && Math.abs(y - this.deckY) > 2.0) return null;
    const g = { x, y, z };
    if ((!near && !this.his(g)) || this.shut(g) || wet(ctx, g) || hazardAt(ctx.physics, g)) return null;
    const r = SORCERER.patch.radius;
    return nearShrine(ctx.level, g, SORCERER.shrineClear + r) || inGlade(ctx.level, g, r) ? null : g;
  }
  onImpact(ctx: SimContext, e: GameEvents['projectileImpact']): void {
    this.balls.impact(ctx, e);
  }
  /** A hit of his has landed. */
  onHit(ctx: SimContext): void {
    if (this.asking) hurtBy(this.asking, ctx.time);
    this.asking = null;
  }

  // ---- the ring
  /** Warn the ring on the ground at `centre`: its place is fixed from here, it lights `warn` s later (light()). */
  warnRing(ctx: SimContext, centre: Vec3, warn: number): void {
    const R = SORCERER.ring;
    const from = { x: centre.x, y: centre.y + 1, z: centre.z };
    const reach: number[] = [];
    const onFloor = this.deckY !== null || Math.abs(centre.y - ctx.physics.terrainHeight(centre.x, centre.z)) > 0.2;
    const surf = (sx: number, sz: number) =>
      onFloor ? ctx.physics.groundHeight(sx, sz, (this.deckY ?? centre.y) + 2.5).y : ctx.physics.terrainHeight(sx, sz);
    for (let i = 0; i < RING_RAYS; i++) {
      const a = (2 * Math.PI * i) / RING_RAYS;
      const x = centre.x + Math.cos(a) * R.outer;
      const z = centre.z + Math.sin(a) * R.outer;
      const h = ctx.physics.raycast(from, { x, y: surf(x, z) + 1, z });
      // (and only as far as the ground stays where feetTouch lets it burn: no flame is shown on a slope where nothing hurts)
      let to = h ? h.t * R.outer : R.outer;
      for (let d = 0, last = false; !last; ) {
        const q = Math.min(d + 0.1, to);
        last = q >= to;
        const t = surf(centre.x + Math.cos(a) * q, centre.z + Math.sin(a) * q);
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
    ctx.events.emit('groundTell', { ownerId: this.ownerId, kind: 'fireRing', a: { ...centre }, radius: R.outer, halfWidth: RING_HALF, reach, duration: warn + R.closeTime, dangerStart: warn, hurtHeight: SORCERER.patch.hurtHeight, startTime: ctx.time, tellId, litEvent: true, ...(this.deckY !== null ? { deckY: this.deckY } : {}) });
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
    ctx.events.emit('groundTell', { ownerId: this.ownerId, kind: 'fireCage', a: { ...centre }, radius: C.radius, halfWidth: CAGE_HALF, duration: warn + C.stands, dangerStart: warn, hurtHeight: C.hurtHeight, startTime: ctx.time, tellId, litEvent: true , ...(this.deckY !== null ? { deckY: this.deckY } : {}) });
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
  /** (set by his owner) how many of his patches may burn at once now; undefined: SORCERER.patch.most */
  mostPatches: (ctx: SimContext) => number | undefined = () => undefined;
  /** (set by his owner) may the ground at `at` burn, with him where he now is? */
  mayBurn: (at: Vec3) => boolean = () => true;
  /** … and never in his cage, nor right outside it, where who rolls out comes to stand. */
  private mayLie(at: Vec3): boolean {
    const C = SORCERER.cage;
    return (!this.cage || distXZ(at, this.cage.centre) >= C.radius + CAGE_HALF + C.ground.out + SORCERER.patch.radius) && this.mayBurn(at);
  }
  /** Flames where a ball came down, or in the middle of a closed ring (the ring itself announced that place). */
  private ignite(ctx: SimContext, at: Vec3, storm: Storm | null = null): void {
    if (!this.mayLie(at)) return;
    const id = lightPatch(ctx, at, { id: this.ownerId, admit: (c, v) => this.admit(c, v), storm, most: this.mostPatches(ctx), asks: (s) => (this.asking = s) });
    if (id !== null) this.patches.add(id);
  }
  onZoneEnd(id: number): void {
    this.patches.delete(id);
  }

  /** Every step, alive or dead: the ring closes, the cage stands, the ground burns. */
  update(ctx: SimContext): void {
    this.balls.step(ctx);
    this.stepRing(ctx);
    this.stepCage(ctx);
    if (this.patches.size) fireField(ctx.physics).update(ctx);
    this.asking = null; // (nothing came of it: he evaded that burn)
  }
  /** His fireballs are taken out of the air. */
  cutBolts(_ctx: SimContext): void {
    this.balls.cut();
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
