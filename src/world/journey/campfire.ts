// THE CAMPFIRE's CLEARING AND ITS WOOD, behind the Bandit King's fort: a hidden ring with one great cherry in the middle, a fire and a
// well, in a wood of cherries as thick as the sakura maze's (the user: "make sure the forrest is dense back there to match the maze").
// One narrow way leads in from the fort's back corner, and its bend hides the clearing until the last metres.
//
// It stands IN PLACE of the woods behind the camp (campWoods.ts), on their ground and by their rules. Its ground is levelled by
// `campfireGround.ts`, which goes on and off with it. Three enemies come later: their posts are here as data, nobody is placed.
import type { Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { CAMPFIRE_GROUND } from '../campfireGround';
import { along, campGround, CAMP_WOODS, farFrom, inCampWoods, woodPoints } from './campWoods';
import { denseCover } from './denseCover';
import { heartWell } from './heartWell';
import { Parts } from './kit';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type P2 = readonly [number, number];
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** the clearing and its wood on or off (off: the camp woods stand there as before) */
export const CAMPFIRE_ON = { on: true };

export const CAMPFIRE = {
  /** the level ring (campfireGround.ts) */
  ring: { at: CAMPFIRE_GROUND.at, r: CAMPFIRE_GROUND.r, y: CAMPFIRE_GROUND.y },
  /** the way in, from the fort's back corner: half its width, and the width of the worn path drawn on it. `smooth`: the drawn line keeps
   *  inside the lane at the bend (smoothWay's own 5.5 m would cut the corner) */
  lane: { line: [[-36.5, -151.5], [-41, -150.2], [-44.6, -146.6], [-44.4, -142.6]] as P2[], half: 1.1, path: 1.4, smooth: { radius: 3, reach: 0.8 } },
  /** The cherries. `space`, `scale`, `near` (metres from the lane or the ring: the fuller tree) are the maze's. `ring`: from the ring's centre, and
   *  `lane`: from the lane's edge, each plus the trunk's radius. `clear`: from any other solid, plus the radius: over 1 m even corner to corner.
   *  `step`: how finely places are tried; fine, so that no gap that would hold a tree is left */
  cherry: { space: 3.15, scale: [0.88, 1.25], near: 4.2, ring: 12.4, lane: 1.1, clear: 1.3, step: 0.5, foot: 0.6, top: 1.8 },
  /** One cherry is set first, in the straight line from the lane's start (an eye `eye` m up) to the great trunk at height `at`: the wood's own
   *  chance does not close that line on every seed. Tried `from` to `to` m along it, at most `off` m beside it. `top`: its trunk is solid a little higher
   *  than the others' 1.8 m, for on seeds 1 and 12 the line passes 2 to 14 cm over what those would close (drawn, it is far taller) */
  screen: { eye: 1.6, at: 7.2, from: 3, to: 11, off: 0.4, scale: 1.25, top: 2.2 },
  /** THE OPEN SIDE, from the lane round to the north: cherries in rows behind one another, so that he looks into a wood from the ring (the user: "dense back there"), with low ferns under them and NO
   *  thick growth. Nothing there hides a man: the two watchmen by the stair keep their open ground, and it stays a second way in, past them (the Mechanics Lead 1f9db4a6). `area`: x0, z0, x1, z1; its east
   *  edge keeps off the bank of the moat round the fort (banditMoat.ts). `space`: m between two of them, `rocks`, `post`: m from the round rocks' middle and from a watchman's places, `fern`: how near to those.
   *  `free` (x, z, m): no cherry here, though its place stays taken for the others: behind it a watchman a metre away lost him for 8 s (campfireWay row 7; the Mechanics Lead 8ea33c95) */
  side: { area: [-49, -147, -36.4, -115], space: 3.3, ring: 13, rocks: 4.4, post: 5, scale: [1, 1.25], step: 0.5, fern: 3, free: [-40.2, -129.7, 0.6] },
  /** … `tall`: nearer to the ring's centre only low ferns grow. He fights with his back to the wood, the ring's edge at 12 m, and the camera hangs 6.5 m behind him: with shrubs
   *  from 15 m on they hid a white's leap that hit him (campfireSight.mjs, ordinary 12).
   *  `bank`: where the ground within `r` of the centre rises more than `up` over the ring, no fern grows either: the slope presses the camera down among them (decent 4) */
  under: { step: 1.5, clear: 0.4, ring: 12.3, tall: 20, bank: { r: 18.5, up: 0.4 }, lane: 1.4 },
  /** the dense growth keeps this far from the ring's centre and from the lane's middle; its boxes are the camp woods', but more of them may be
   *  needed: they follow a round edge and a bend */
  growth: { ring: 12.3, lane: 1.3, max: 45 },
  /** a giant (the user: "larger trees than this" at every heart battle): drawn 23 m high by World Art 2, solid to `y1`: from a higher top a touch
   *  and his double jump would come too near the shelf (World Terrain) */
  great: { scale: 2.3, r: 1.35, y0: 5.4, y1: 12 },
  fire: { at: [-58.6, -139.2], scale: 1.2 },
  /** the well every heart battle shares (heartWell.ts), its open side to the great tree */
  well: { at: [-47.8, -131], yaw: Math.atan2(CAMPFIRE_GROUND.at[0] + 47.8, CAMPFIRE_GROUND.at[1] + 131) },
  /** who stands here: campfireFight.ts */
  posts: { berserker: [-57.9, -142.7], whites: [[-61.6, -140.6], [-61.9, -136.9]] },
} as const;

/** metres from the ring's centre */
export const ringD = (x: number, z: number): number => Math.hypot(x - CAMPFIRE.ring.at[0], z - CAMPFIRE.ring.at[1]);
/** metres from the lane's middle */
export const laneD = (x: number, z: number): number => along(CAMPFIRE.lane.line, x, z);
/** Is this point in the wood's dense growth: the camp woods' ground less the ring and the way in? (`slopeDeg`: the ground's slope there) */
export const inCampfireWood = (x: number, z: number, slopeDeg: number): boolean => inCampWoods(x, z, slopeDeg) && ringD(x, z) >= CAMPFIRE.growth.ring && laneD(x, z) >= CAMPFIRE.growth.lane;

/** World Art 2's trunk under a full cherry: the same line as `trunkRadius` in sakuraMaze.ts, which keeps it to itself */
const trunkRadius = (trail: boolean, scale: number, seed: number) => mm((trail ? 0.382 : 0.48) * (0.9 + 0.13 * scale) + 0.023 * (seed % 3));

export function journeyCampfire(ctx: JourneyCtx): LegStructures {
  const C = CAMPFIRE, W = CAMP_WOODS;
  const P = new Parts(ctx.terrain, 1, 0);
  const [cx, cz] = C.ring.at;
  const rng = new Rng(ctx.seed * 9209 + 41);

  // --- cleared: the valley's own trees, rocks and undergrowth in the ring and on the lane, each by itself, so nothing beside them goes
  const spot = (x: number, z: number, what: Parameters<Parts['clear']>[4]) => P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, ...what });
  const fromRing = ({ min, max }: Solid['box']) => Math.hypot(Math.max(min.x - cx, 0, cx - max.x), Math.max(min.z - cz, 0, cz - max.z));
  const goes = (s: Solid): boolean => {
    if (s.tag !== 'trunk' && s.tag !== 'outcrop' && !(s.tag === 'rock' && s.shape === 'cylinder')) return false;
    const { min, max } = s.box;
    return fromRing(s.box) < C.ring.r + 0.1 || laneD((min.x + max.x) / 2, (min.z + max.z) / 2) - Math.hypot(max.x - min.x, max.z - min.z) / 2 < C.lane.half + 0.1;
  };
  for (const s of ctx.ground.solids) if (goes(s)) spot((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, { trees: true, rocks: true, outcrops: true });
  for (const { pos: { x, z } } of ctx.ground.decor) if (ringD(x, z) < C.under.ring || laneD(x, z) < C.lane.half + 0.1) spot(x, z, { trees: true, undergrowth: true });
  // (a hiding place whose bamboo is gone would hide him in the open)
  for (const q of ctx.ground.zones) if ((q.kind === 'thicket' || q.kind === 'grass') && fromRing(q.box) < C.ring.r) spot((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2, { zones: true });

  const { h, slope, inside, clearOf, toEdge, byShelf } = campGround(ctx, P, (s) => !goes(s));

  // --- the clearing: the great cherry, the fire, the well
  const mouth = C.lane.line[C.lane.line.length - 1];
  /** … a round trunk nobody can climb or stand on (contract, `Solid.slideTop`) */
  const trunk = (x: number, z: number, r: number, y0: number, y1: number) =>
    Object.assign(P.solid(box3(x - r, y0, z - r, x + r, y1, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  P.decor('blossom', cx, cz, { y: C.ring.y, scale: C.great.scale, yaw: Math.atan2(mouth[0] - cx, mouth[1] - cz), tag: 'campfire-cherry' });
  trunk(cx, cz, C.great.r, C.great.y0, C.great.y1);
  P.decor('campfire', C.fire.at[0], C.fire.at[1], { y: C.ring.y, scale: C.fire.scale });
  heartWell(P, C.well.at, C.well.yaw);

  // --- the way in, drawn as a worn path
  P.out.paths.push({ id: 'campfire-way', width: C.lane.path, surface: 'earth', points: smoothWay(C.lane.line, C.lane.smooth).map(([x, z]) => ({ x, y: h(x, z), z })) });

  // --- the cherries: packed round both, by the camp woods' rules for a trunk
  const trunks: P2[] = [];
  /** metres from the edge of the lane or the ring, whichever is nearer */
  const edge = (x: number, z: number) => Math.min(laneD(x, z) - C.lane.half, ringD(x, z) - C.ring.r);
  const radius = (x: number, z: number, scale: number, seed: number) => trunkRadius(edge(x, z) < C.cherry.near, scale, seed);
  const fits = (x: number, z: number, r: number): boolean =>
    ringD(x, z) >= C.cherry.ring + r && laneD(x, z) >= C.lane.half + C.cherry.lane + r && farFrom(trunks, x, z, C.cherry.space) && inside(x, z) && h(x, z) <= W.cherry.footMax
    && clearOf(x, z, C.cherry.clear + r) && toEdge(x, z) >= W.contain + 0.6 && !byShelf(x, z, W.shelf.off + 1); // (0.6 m, 1 m: over the widest trunk's radius)
  /** the tree's front (+z of its own) to the nearest point of the lane or the ring: World Art 2 lifts the blossom on that side */
  const faces = (x: number, z: number): number => {
    if (ringD(x, z) - C.ring.r < laneD(x, z) - C.lane.half) return Math.atan2(cx - x, cz - z);
    let to: P2 = mouth, d = Infinity;
    for (let i = 1; i < C.lane.line.length; i++) {
      const [a, b] = [C.lane.line[i - 1], C.lane.line[i]], dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      const q: P2 = [a[0] + dx * t, a[1] + dz * t], m = Math.hypot(q[0] - x, q[1] - z);
      if (m < d) [d, to] = [m, q];
    }
    return Math.atan2(to[0] - x, to[1] - z);
  };
  const cherry = (x: number, z: number, scale: number, seed: number, top: number = C.cherry.top): void => {
    const y = h(x, z);
    trunks.push([x, z]);
    P.decor('blossom', x, z, { y, scale, seed, yaw: faces(x, z), tag: edge(x, z) < C.cherry.near ? 'sakura-trail' : 'sakura-wall' });
    trunk(x, z, radius(x, z, scale, seed), y - C.cherry.foot, y + top);
  };
  // the first one closes the line from the lane's start to the great trunk (as near that line as the lane's own room lets it stand)
  {
    const S = C.screen, [ax, az] = C.lane.line[0], l = Math.hypot(cx - ax, cz - az), [ux, uz] = [(cx - ax) / l, (cz - az) / l];
    const eye = h(ax, az) + S.eye, seed = rng.int(1, 1 << 30);
    let best: { x: number; z: number; off: number } | null = null;
    for (let s: number = S.from; s <= S.to; s += 0.1)
      for (let off = -S.off; off <= S.off; off += 0.05) {
        const x = mm(ax + ux * s - uz * off), z = mm(az + uz * s + ux * off), r = radius(x, z, S.scale, seed);
        if (Math.abs(off) > r - 0.1 || (best && Math.abs(off) >= best.off)) continue;
        const over = eye + ((S.at - eye) * s) / l - h(x, z); // (the line's height over the tree's foot: it must meet the trunk)
        if (over < -C.cherry.foot + 0.1 || over > S.top - 0.1 || !fits(x, z, r)) continue;
        best = { x, z, off: Math.abs(off) };
      }
    if (best) cherry(best.x, best.z, S.scale, seed, S.top);
  }
  for (const [px, pz] of woodPoints(rng, C.cherry.step)) {
    // (to the millimetre, as the level stores them: a trunk's centre is its tree's exactly)
    const x = mm(px), z = mm(pz), scale = rng.range(...C.cherry.scale), seed = rng.int(1, 1 << 30);
    if (fits(x, z, radius(x, z, scale, seed))) cherry(x, z, scale, seed);
  }

  // --- the undergrowth
  for (const [x, z] of woodPoints(rng, C.under.step)) {
    if (ringD(x, z) < C.under.ring || laneD(x, z) < C.under.lane || !inside(x, z) || !clearOf(x, z, C.under.clear)) continue;
    const shrub = rng.chance(0.55) && ringD(x, z) >= C.under.tall;
    const plant = { scale: shrub ? rng.range(1.5, 2.5) : rng.range(0.9, 1.4), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: shrub ? 'shrub' : 'fern' };
    // (after the dice, so that no other plant changes)
    if (ringD(x, z) < C.under.bank.r && h(x, z) > C.ring.y + C.under.bank.up) continue;
    P.decor('grass', x, z, plant);
  }

  // --- the dense growth: large, overlapping boxes (denseCover.ts), as in the camp woods, round the ring and the lane
  const cover = denseCover({
    x0: W.box.x0, z0: W.box.z0, x1: W.box.x1, z1: W.box.z1,
    thick: (x, z) => inCampfireWood(x, z, 0),
    height: (x, z) => (slope(x, z) < W.slope ? h(x, z) : Infinity),
    ...W.growth,
    max: C.growth.max,
  });
  for (const b of cover.boxes) P.out.zones.push({ kind: 'thicket', dense: true, box: box3(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1), tag: 'camp woods' });

  // --- the open side's cherries and ferns: last and with dice of their own, so nothing above moves
  {
    const S = C.side, own = new Rng(ctx.seed * 7919 + 113), [x0, z0, x1, z1] = S.area;
    const posts = (x: number, z: number) => Math.min(...W.watch.map(([a, b]) => Math.hypot(x - a, z - b)));
    const spots = (step: number): P2[] => {
      const all: [number, number, number][] = [];
      for (let z = z0; z < z1; z += step) for (let x = x0; x < x1; x += step) all.push([mm(Math.min(x1, x + own.range(0, step))), mm(z + own.range(0, step)), own.next()]);
      return all.sort((a, b) => a[2] - b[2]).map(([x, z]): P2 => [x, z]);
    };
    for (const [x, z] of spots(S.step)) {
      const scale = own.range(...S.scale), seed = own.int(1, 1 << 30), r = radius(x, z, scale, seed);
      if (ringD(x, z) < S.ring + r || laneD(x, z) < C.lane.half + C.cherry.lane + r || !farFrom(trunks, x, z, S.space) || slope(x, z) >= W.slope || h(x, z) > W.cherry.footMax) continue;
      if (Math.hypot(x - W.rocks.at[0], z - W.rocks.at[1]) < S.rocks + r || posts(x, z) < S.post + r) continue;
      if (clearOf(x, z, C.cherry.clear + r) && toEdge(x, z) >= W.contain + 0.6 && !byShelf(x, z, W.shelf.off + 1)) {
        if (Math.hypot(x - S.free[0], z - S.free[1]) < S.free[2]) trunks.push([x, z]);
        else cherry(x, z, scale, seed);
      }
    }
    for (const [x, z] of spots(C.under.step)) {
      if (ringD(x, z) < C.under.ring || laneD(x, z) < C.under.lane || inside(x, z) || posts(x, z) < S.fern || slope(x, z) >= W.slope || !clearOf(x, z, C.under.clear) || !farFrom(trunks, x, z, 0.8)) continue;
      P.decor('grass', x, z, { scale: own.range(0.9, 1.4), seed: own.int(1, 1 << 30), yaw: own.range(0, Math.PI * 2), tag: 'fern' });
    }
  }

  // (the record a test finds this structure by, as the maze's: the ground of the fight to come, off the road)
  P.out.checks.fights.push({ key: 'CF-clearing', x: cx, z: cz, stealth: true });
  return P.out;
}
