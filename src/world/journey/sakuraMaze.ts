// THE SAKURA MAZE BEFORE THE BANDIT KING (the user, having walked the first one: "less of a tree maze … I want thick bushy trees
// everywhere. We can drop the need for the valley walls, if we make a proper wall in front of the bandit king arena and make the gate
// the same concept. It would be fun if there were 3 gatekeeper enemies that all need to fall to open the gate"). The bamboo road runs
// on as it was to the ford, turns to blossom there, and one trail winds through a wood of cherries on the valley's own ground: past the
// blue heavy, by its other two keepers, to the toll gate in a wall that closes the valley from hillside to cliff (the user's choice, version B).
import type { BarredGate, Growth, Level, Solid } from '../../core/contract';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { SAKURA_BANK_BEFORE } from '../sakuraBankBefore';
import { plantBlend, SAKURA_BLEND_ON } from './sakuraBlend';
import { finishHidden, plantHidden, SAKURA_HIDDEN_ON } from './sakuraHidden';
import { Parts } from './kit';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type P2 = readonly [number, number];
/** x0, z0, x1, z1, y0, y1 */
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** the maze on or off */
export const SAKURA_MAZE_ON = { on: true };
/** the second flight, from the archer's floor to the tower's roof, on or off: off until the bandits who climb it strike from its steps (the Mechanics Lead 3c422530) */
export const SAKURA_STEPS_ON = { on: true };

export const SAKURA_MAZE = {
  /** the old bamboo road is left here, on the ford's far bank */
  from: -206,
  /** … and its last stretch before that, which the first cherries stand beside */
  approach: [[62.0, -229.7], [62.7, -224.3], [63.0, -218.9], [62.8, -213.5], [61.6, -206]] as P2[],
  /** the trail, ford to toll gate, as drawn (walked line: `sakuraTrail()`): on the ground as it lies, 24° at its steepest */
  trail: [[61.6, -206], [61.2, -204], [64.5, -197.5], [65, -192], [58, -189], [49.5, -187], [45.5, -181.5], [48.5, -175.6], [57, -173.5], [62.5, -167], [65, -159.5], [68.5, -152.5], [77, -150], [84, -146], [84.5, -139], [80, -133], [74.5, -127], [69, -122], [65.5, -114], [65, -105], [63.5, -96], [60, -86], [54, -79.5], [46, -83], [41, -90], [41.5, -99], [40, -107], [38.6, -114.5], [38.4, -122], [40.5, -129], [46, -134], [51.5, -138.5], [51, -144], [44.5, -145.5], [37, -145], [31, -145]] as P2[],
  width: 3.6,
  /** side paths: to the round rocks, a dead end; to camp 2, which nobody has to take; and the short way in to the camp in the hollow */
  sides: { rocks: [[66.6, -156], [63, -151.2], [59.6, -149.4]], camp2: [[64.8, -104.5], [60.5, -105.6], [56.4, -106.4]], hollow: [[54, -79.6], [54, -77], [51.8, -74.6], [53, -71.6]] } as Record<string, P2[]>,
  sideWidth: 2.2,
  /** open rounds in the wood: centre x, z, radius */
  clearings: {
    rocks: [59.5, -149.5, 2.6], yard: [45.8, -175, 4.6], camp1: [72, -160, 5.4], camp2: [52.8, -106.6, 4.4], hollow: [55.5, -70.8, 8.3], court: [43, -145, 6.4], half: [80, -128.2, 2.8], gateCache: [35.8, -110.8, 2.2],
  } as Record<string, readonly [number, number, number]>,
  /** The camps, by place (fixed enemy ids; a group each). A keeper is the FIRST of his camp, and the gate counts only him (`BarredGate.only`):
   *  the lieutenant's two men are in his group, because he leads whoever shares it (lieutenant.ts), and need not fall. */
  camps: {
    lieutenant: { keeper: true, group: 340, ids: [2500, 2501, 2502], class: 'lieutenant', fire: [72.6, -160.4], tent: [75.6, -157.6], men: [{ at: [69.8, -158.9], face: [65, -159.5] },
      { class: 'bandit', at: [74.4, -159.8], face: [72.6, -160.4], rest: 'sit' }, { class: 'bandit', at: [73.4, -162.2], face: [72.6, -160.4], rest: 'sit' }] },
    // (12 m off the trail on both sides, the wood between: a sitting bandit sees 10.8 m, so whoever keeps to the path passes them)
    camp2: { keeper: false, group: 341, ids: [2503, 2504, 2505], class: 'bandit', fire: [52.8, -106.6], men: [{ at: [54.2, -105.4], face: [52.8, -106.6], rest: 'sit' }, { at: [51.6, -105.4], face: [52.8, -106.6], rest: 'sit' }, { at: [53, -108.4], face: [52.8, -106.6], rest: 'sit' }] },
    berserker: { keeper: true, group: 342, ids: [2506], class: 'berserker', fire: [45.6, -150.2], men: [{ at: [39, -145], face: [51, -142] }] },
    // (the ronin's place once. The user: "a camp of bandits where the ronin is with an archer tower platform to introduce the concept before the
    // bandit king arena": two at a fire, and an archer over them on the watchtower, `watch`)
    hollow: { keeper: false, group: 343, ids: [2507, 2508, 2509], class: 'bandit', fire: [50.4, -69], men: [{ at: [48.9, -67.6], face: [50.4, -69], rest: 'sit' }, { at: [51.4, -70.9], face: [50.4, -69], rest: 'sit' },
      { class: 'archer', at: [61.7, -69.1], face: [54, -77], on: 'tower' }] },
  } as Record<string, { keeper: boolean; group: number; ids: number[]; class: 'bandit' | 'berserker' | 'lieutenant'; fire?: P2; tent?: P2; men: { class?: 'bandit' | 'archer'; at: P2; face: P2; rest?: 'sit'; /** he stands on the watchtower's floor, not on the ground */ on?: 'tower' }[] }>,
  /** THE WATCHTOWER CAMP in the hollow. He sees the tower and her over a palisade from the path; she cannot see him before he steps through its one
   *  opening. Heights are over the ground under each piece */
  watch: {
    /** the tower's plan (no farther north: on seed 5 the slope up to the shelf begins at z -66), and its floor: `up` over the stair's foot, and `least`
     *  over the highest ground under it. No rail: he may step onto it from the stair */
    tower: { x0: 59.5, z0: -69.5, x1: 62.5, z1: -66.5 },
    floor: { up: 3.5, least: 3, thick: 0.3 },
    post: 0.3,
    /** one flat slab he can land and stand on (the user: "theres no reason for this imo, we can make it a standing platform"): her headroom, and its top
     *  over the floor's */
    roof: { under: 2, top: 2.2 },
    /** foot to floor, rising east, as wide as the tower: a bandit steers straight at his man, so every line from the fire must lead up it (and the
     *  base is boarded up: nobody gets in under her). The last riser is the floor's own edge */
    stair: { x0: 53.4, x1: 59.5, z0: -69.5, z1: -66.5, riser: 0.3 },
    /** a second flight, from the stair's top round the tower to its roof (the user, of the two bandits: "They should be able to climb up and chase you"). A landing level with the floor beside the
     *  stair's last tread, from x `x0`; treads up along the tower's north side to z `z1`; and at the roof's north-east corner a place to turn, to x `x1` and back to z `z0`, one riser under the roof.
     *  All of it under the open sky and solid down into the ground, for the bandits' map knows one floor to a spot. It asks every 1.5 m (here at z -66, x 58.5 and 63), and there each piece must lie
     *  0.4 m in from its open edge; no tread under 0.46 m deep (the bandit coder 28f5261a). No broader: on seed 5 the hillside begins at z -65.7 */
    steps: { x0: 57.4, x1: 63.9, z0: -68.5, z1: -65.2, tread: 0.46, risers: 8 },
    /** along the outside of the bend, `off` from the path's middle, from z `from` on the way down to z `to` on the way on, in short pieces
     *  that overlap (`step`: none leans in nearer than 1.9 m) */
    palisade: { off: 2.6, high: 3.4, thick: 0.3, from: -98, to: -93, step: 0.5 },
    /** … but by the approach it runs straight, and there he can run along it (the user: "I cannot wall run the fence near the bandit camp, which is strange - and ruins and oppertunity for a cool
     *  entrance with a strike downward"). No wall that sheds him can be run on but along a drawn line (`FENCE_LINES`: the curve, and this leg with it), and neither can a piece under 1.2 m wide: so long pieces from the curve at z `z0` north along `x` to the corner at `z1`,
     *  and from there west along `z1` to the opening at `x0`. Their uppermost `cap` metres are pieces of their own, drawn as the points; he may catch and stand on them. He kicks off the first leg to the north-west, over the
     *  second, and comes down at the fire. The second lies farther from the path and lower than the curve did, so it is as much higher as it must be: the archer (`eye` over her floor) sees nobody `tall` on
     *  his way to the opening. `jamb`: from its west end a short piece like the curve's leads back to the opening's old edge, so the way in is no wider than it was. (Five places were tried, twelve kinds of player each: from this one all of them hit in 44 to 54 of 60, from x 63 and z -78.6 in 19 to 48: sakuraFence.test.ts) */
    straight: { x: 62, z0: -85.4, z1: -76.9, x0: 55.9, piece: 1.8, cap: 0.4, eye: 1.6, tall: 1.6, jamb: [55.87, -79.05] as P2 },
    /** … its one opening: x, z, and no part of it nearer than this */
    opening: [54, -77, 1.7] as readonly [number, number, number],
    /** and a screen just inside it, so the opening shows nothing of the tower */
    screen: [[53.4, -75.2], [58.2, -75.2]] as P2[],
    /** cover on the way to her: carts, by their middles */
    carts: [[50.3, -73.2], [58.4, -72.1]] as P2[],
    cart: { x: 1.6, z: 1.2, high: 1.5 },
    /** how deep every piece stands in the ground */
    foot: 0.6,
    /** kept free round all of it: of plants, of the middle of a trunk (so 1.1 m from its bark: nobody gets wedged) */
    free: 1.6,
    trunk: 1.7,
    /** … and no crown within `view` of the lines from these places on the path to the tower */
    views: [[57.5, -83.6], [60.5, -87.4]] as P2[],
    view: 2.5,
    // (for World Art: a banner hangs from the tower's west side at (59.5, -68). Drawn only, no solid: not placed here)
  },
  /** THE GATE'S THREE KEEPERS (the user: "the 3 required fights are the blue knight, the bandit lieutenant, and the berserker"): the first of each
   *  camp marked `keeper`, and the toll-road's heavy, who has stood in his yard since before the maze (layout.ts) */
  /** `at`: where he stands; `seen`: the place 20 m before him on the way, from which the first heavy must be in plain view (`teachingHeavyProblems`) */
  heavy: { group: 18, id: 112, at: [45.1, -173.7] as P2, seen: [58.5, -189.3] as P2 },
  // (nobody here has ground of his own, `EnemySpawn.guardBox`: a melee enemy who may not cross a line is beaten by whoever dances on it, the bandits 20 times
  // of 20, the berserker up to 5 of 20 where he else never loses. The Mechanics Lead, 2026-12-23. Fights are kept apart by where they stand)
  /** the trunks that bait the berserker's rush (with his coder: the rush ends where the growth begins, so the one at (49, -152) has a small clearing
   *  of its own in front of it, `growth.clear`) */
  bait: [[44, -138], [49, -152], [40.6, -151], [39.4, -138.6]] as P2[],
  /** the gate's own ground: all of the maze he may have to search for its keepers */
  court: { x0: 33.5, z0: -204, x1: 112, z1: -64 },
  /** the Fort shrine stands BEHIND the gate, before the bridge (the Mechanics Lead: the Sakura shrine at the start, this one before the King, none
   *  between). A death takes everything back to the last save, the keepers too (once the death rule is in), so the stretch is one life long: two ink
   *  caches help him through it, half-way between the lieutenant and the hollow, and before the last bend to the gate */
  shrines: { fort: [29, -148.6] as P2 },
  caches: { half: [80, -128.2], gate: [35.4, -111] } as Record<string, P2>,
  /** … and their ids among `Level.pickups`, fixed: a saved run knows an emptied cache by it (the game shell coder; numbered after the others they moved as soon as summer's 2002 was on the map) */
  cacheIds: { half: 101, gate: 102 } as Record<string, number>,
  /** the stream's gate (a fixed grate) and the toll gate (barred until its keepers fall), as their artist built them */
  water: { z0: -171, z1: -168, y0: 1.5, wall: [25.5, 33.5] as P2, top: 8.25, open: [26.75, 32.25] as P2, arch: 6.4 },
  toll: { x0: 30.5, x1: 33.5, y0: 3, wall: [-149.5, -140.5] as P2, top: 12.4, open: [-146.8, -143.2] as P2, arch: 10.5 },
  group: 901,
  /** the toll gate's id among `Level.barredGates`: fixed, for a saved run names its open gates by it (the palace has 1 to 6, 8 and 11 to 15, the stables 20) */
  gateId: 21,
  /** the Fort shrine's own number, and what the old map's number `was` leads to (`Level.retiredShrines`): that one stood before the gate, this one behind it, so a
   *  run saved at the old one starts at the Sakura shrine, before the maze, and not past every keeper (sakuraSave.test.ts) */
  shrineIds: { was: 3, fort: 31, to: 1 },
  /** the lanterns, on the outside of the bends; two on the inside, where the palisade stands on the outside. x, z, and the metres from the path's
   *  middle if not the usual */
  lanterns: [[66.6, -198.8], [51.3, -190.0], [51.7, -178.6], [60.2, -169.4], [70.6, -149.6], [87.2, -142.4], [84.6, -133.6], [66.2, -118.8], [61.0, -92.2], [54, -82, 2.4], [44.2, -87.6, 2.4], [44.2, -106.4], [41.4, -118.2], [53.8, -141.4], [48.6, -148.4]] as (readonly [number, number, number?])[],
  /** THE CHERRIES (World Art 2): the fuller tree beside the trail and round the fights (`sakura-trail`), the fullest behind it (`sakura-wall`) */
  cherry: { near: 1.1, first: 4.2, far: 17, space: 3.15, slope: 45, clear: 1.7, scale: [0.88, 1.25] as P2, inside: 2.2, bend: 26, face: 1.5, wall: 4 },
  /** the bamboo gives way to blossom over these metres (the user: "extend the bamboo to here, then transition shortly after") */
  turns: { blossom: [-222, -201] as P2, cane: [-217, -196] as P2 },
  /** THE GROWTH (contract: `Level.growths`): off the trail it is thick and slow, so the path is the way. It keeps off the stream and the ford */
  growth: {
    trailHalf: 1.9,
    bounds: [[58, -203.5], [80, -207], [80, -190], [72, -180], [78, -168], [108, -166], [112, -150], [104, -132], [84, -118], [76, -104], [74, -84], [72, -64], [25.5, -64], [25.5, -82], [29.5, -86], [29.5, -102], [33.5, -106], [33.5, -157], [39, -157], [39, -171], [34.8, -176.5], [37.5, -181], [46, -189.5], [50.5, -194.5], [55, -199]] as P2[],
    // (the watchtower's, 8.85: as far as its plants stand off, so they all stand in the growth, and the screen of the hidden path stays tall)
    clear: [[48.2, -150.6, 1.6], [45.8, -175, 6.5], [72, -160, 6.4], [52.8, -106.6, 5], [55.5, -70.8, 8.85], [43, -145, 7.4], [80, -128.2, 3.4], [35.8, -110.8, 2.8], [59.5, -149.5, 2.8]] as (readonly [number, number, number])[],
  },
  /** ground kept open whatever the wood does: room for the chase camera east of the berserker's court, the heavy's yard, both gates, the round rocks, the ford, its shrine and its three men. x, z, radius */
  open: [[47, -145.5, 7], [45.1, -173.7, 5.5], [29.5, -169.5, 7], [31, -145, 6], [62.4, -210, 5], [60.8, -156.2, 3.2], [62, -230, 2.6], [56.6, -225, 5.5]] as (readonly [number, number, number])[],
  /** the Captain, from Sol's review of the lieutenant: nothing to stand on more than `up` over his camp within `reach` with a clear throw */
  perch: { up: 1.6, reach: 26 },
  under: { near: 0.55, far: 14, step: 1.5 },
  /** the chase camera hangs this far behind a player on the trail: no trunk within `clear` of its way */
  camera: { back: 5.6, clear: 1.25, ahead: 12, across: 1 },
  /** where he is sure to stop and fight, no trunk stands within `back` metres behind the place he comes in by, in a strip `half` wide each way that
   *  opens by `open` a metre (the berserker's bait trunks stand all the same) */
  behind: { fights: ['yard', 'camp1', 'hollow', 'court'], back: 7, half: 2.4, open: 0.25, turn: 0.6 },
} as const;

/**
 * THE WALL ACROSS THE VALLEY, from the hillside south of the stream to the cliff under the northern shelf: behind it lie the bridge and the King's
 * fort. The Mechanics Lead's rule for a built wall: its top is 8.2 m over every place he can stand on in front of it (`within` 26 m; one farther off, to
 * `reach`, counts 3 m lower), a slide-off top nobody can rest on; and where it comes near the shelf, which leads past the King's seal, its end stays 4.75 m under the shelf's edge.
 * Runs along one axis, [x0, z0, x1, z1] on their centre line; the two gates' masonry stands between them.
 */
export const KING_WALL = {
  thick: 1.5,
  foot: 0.8,
  over: 8.2,
  within: 26,
  reach: 40,
  farther: 3,
  runs: [
    // (behind the south bank of the moat round the Bandit King's fort and its mouth into the river, `banditMoat.ts`, with the moat and without: it stood across the mouth, whose look the user chose. Its north
    // face is at z -178, where the moat's digging ends, so the ground under it is the same in both. West of it the hill is too steep to stand on)
    { key: 'south', run: [11, -178.75, 25.5, -178.75], top: 15.2 },
    // (the corner by the river arch stands 5.5 m out, so the arch is whole, both feet clear of the side wall: the user, "could we make this sit
    // a bit cleaner?")
    { key: 'arch-side', run: [33.5, -169.5, 37.5, -169.5], top: 15.2 },
    { key: 'corner', run: [37.5, -169.5, 37.5, -158], top: 15.2 },
    { key: 'corner-step', run: [32, -158, 37.5, -158], top: 15.2 },
    { key: 'gate-south', run: [32, -158, 32, -149.5], top: 15.2 },
    { key: 'gate-north', run: [32, -140.5, 32, -136], top: 15.2 },
    { key: 'gully', run: [32, -136, 32, -120], top: 16.2 },
    { key: 'pond', run: [32, -120, 32, -104], top: 18 },
    // (no lower: at 17.5 it is 6 cm short of the rule on seed 5, from the hillside at (70, -93))
    { key: 'pond-step', run: [28, -104, 32, -104], top: 18 },
    // (beside the high shelf, whose edge is at y 21, no higher than this: from a touch of the top, with every move left, his feet stay 3.8 m under the edge, World Terrain's real player; the
    // Mechanics Lead asks for 3, 9f8cb650. For the same reason no tower stands on their corner)
    { key: 'meadow', run: [28, -104, 28, -84], top: 17.5 },
    { key: 'meadow-step', run: [24, -84, 28, -84], top: 17.5 },
    // (lower: it ends beside the high shelf, whose edge is at y 21, and may be no step onto it. World Terrain's real player: at 16.25 nobody in 8,200 tries; at 18 nobody in
    // 13,408 either, but he came within 1.4 m of the edge, too little beside a way past a living boss: the Mechanics Lead c0300942. From the
    // watchtower's roof the rule is up to 1.4 m short here, `roofShort`: 35 m off, and he never gets that far, sakuraTower.test.ts)
    { key: 'cliff', run: [24, -84, 24, -58], top: 16.25 },
  ] as { key: string; run: readonly [number, number, number, number]; top: number }[],
  /** from the south run to the river arch, against its west end (whose masonry is drawn for a wall to cover it) and off its front: both its feet stand free. `closeKingWall` adds it after every other solid, with a number below nought (`id`) as the moat's fronts have, so that it takes none a later piece may want; its foot is fixed, for the moat's mouth digs beside it */
  back: { run: [24.75, -178, 24.75, -168.75] as readonly [number, number, number, number], top: 15.2, foot: 2, id: -2200 },
  /** over the gates' own masonry */
  overGate: 15.2,
  /** the one exception to the rule, from the watchtower's roof alone (35 m off): the runs, and by how much each at most. He arrives 8 m under their tops: sakuraTower.test.ts */
  roofShort: { cliff: 1.45, meadow: 0.3, 'meadow-step': 0.3 } as Record<string, number>,
  towers: [[15, -178.75], [32, -128], [32, -104]] as P2[],
  tower: { side: 3.6, over: 1.8 },
  /** ground cleared of trees and rocks this far each side of it */
  clear: 4,
} as const;
/** metres from the wall's line */
export const wallD = (x: number, z: number): number => Math.min(...KING_WALL.runs.map(({ run: [a, b, c, d] }) => segD(x, z, [a, b], [c, d])), segD(x, z, [24.75, -178], [24.75, -168.75]), segD(x, z, [25.5, -169.5], [33.5, -169.5]), segD(x, z, [32, -149.5], [32, -140.5]));

/** World Art 2's trunk under a full cherry */
const trunkRadius = (trail: boolean, scale: number, seed: number) => mm((trail ? 0.382 : 0.48) * (0.9 + 0.13 * scale) + 0.023 * (seed % 3));

const segD = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const lineD = (line: readonly P2[], x: number, z: number): number => {
  let d = Infinity;
  for (let i = 1; i < line.length; i++) d = Math.min(d, segD(x, z, line[i - 1], line[i]));
  return d;
};

let walked: P2[] | null = null;
/** the trail as it is walked: one flowing line, smoothed whole */
export const sakuraTrail = (): readonly P2[] => (walked ??= smoothWay(SAKURA_MAZE.trail).map(([x, z]) => [mm(x), mm(z)] as const));

/** the palisade's line round the bend, whole (its opening is left out of the pieces, not of the line) */
export const watchLine = (): P2[] => {
  const { straight: q, palisade: { thick, step } } = SAKURA_MAZE.watch, m = thick / 2, line = watchCurve(), a = line.findIndex((p) => inStraight(p)), b = line.length - [...line].reverse().findIndex((p) => inStraight(p));
  return [...line.slice(0, a), ...inSteps([[q.x + m, q.z0], [q.x + m, q.z1 + m], [q.jamb[0], q.z1 + m], q.jamb], step), ...line.slice(b)];
};
/** where the straight fence stands in the curve's place */
const inStraight = ([x, z]: P2): boolean => x > SAKURA_MAZE.watch.straight.x0 - 0.3 && z > SAKURA_MAZE.watch.straight.z0;
/** the line as it was before the straight fence, all of it `off` from the path: the wood is still planted round this one */
const watchCurve = (): P2[] => {
  const trail = sakuraTrail(), { off, from, to, step } = SAKURA_MAZE.watch.palisade;
  const first = trail.findIndex(([, z]) => z >= from);
  let last = trail.length - 1;
  while (trail[last][1] < to) last--;
  const out: P2[] = [];
  for (let i = first; i <= last; i++) {
    const a = trail[i - 1], b = trail[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    out.push([trail[i][0] + ((b[1] - a[1]) * off) / l, trail[i][1] - ((b[0] - a[0]) * off) / l]);
  }
  return inSteps(out, step);
};
/** a line with a point at least every `step` metres */
const inSteps = (line: readonly P2[], step: number): P2[] => line.flatMap((p, i) => {
  const q = line[i + 1];
  if (!q) return [p];
  const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
  return Array.from({ length: n }, (_, k): P2 => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
});
/** metres from a box, in plan */
const boxD = (b: Box3, x: number, z: number): number => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));

/** THE LINES HE CAN RUN ALONG ON THE CURVED PALISADE (the user, version 11: "You should be able to wall run the curving fence along the trail"). Its pieces are boxes along the grid, none 1.2 m wide,
 *  each a step out from the last, and all of them shed him: no wall run holds on those. So the motor follows a drawn line on the solids that name one (`Level.runLines`, `Solid.runLineId`), and on no
 *  other wall that sheds him. Two: from the fence's first post onto the straight leg, to its corner; and from the camp's opening on, round the bend */
export const FENCE_LINES = ['sakura-fence-in', 'sakura-fence-on'] as const;
type Seg = readonly [P2, P2];
/** the curve's built pieces, one after another, by the line they belong to */
const curveRuns = (): { id: string; segs: Seg[] }[] => {
  const { palisade: { thick }, opening: [ox, oz, clear] } = SAKURA_MAZE.watch, half = thick / 2, line = watchCurve(), runs: Seg[][] = [[]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], x0 = Math.min(a[0], b[0]) - half, x1 = Math.max(a[0], b[0]) + half, z0 = Math.min(a[1], b[1]) - half, z1 = Math.max(a[1], b[1]) + half;
    if (boxD(box3(x0, 0, z0, x1, 0, z1), ox, oz) < clear || inStraight([(x0 + x1) / 2, (z0 + z1) / 2])) { if (runs.at(-1)!.length) runs.push([]); }
    else runs.at(-1)!.push([a, b]);
  }
  // (a stub of a post or two beside the opening is no wall to run on)
  const out = runs.filter((r) => r.length > 4);
  if (out.length !== FENCE_LINES.length) throw new Error(`sakura maze: the palisade's curve has ${out.length} parts, not ${FENCE_LINES.length}: ${runs.map((r) => (r.length ? `${r.length} from (${r[0][0].map((v) => v.toFixed(1)).join(', ')})` : 'none')).join('; ')}`);
  return out.map((segs, i) => ({ id: FENCE_LINES[i], segs }));
};
/** the lines on the finished fence, on its side towards the trail (the left one of their direction: `side` 1), outside every corner of its boxes by `EDGE`. HIS BODY IS A BOX along the grid too, and the
 *  motor holds its middle one half-width off the line: where the line runs aslant his corner reaches farther than that, so the line lies out by as much, or he catches on the next piece */
const EDGE = 0.01, BODY = 0.35;
export function fenceLines(level: Level): { id: string; pts: { x: number; z: number; topY: number }[]; side: 1 }[] {
  const { palisade: { thick }, straight: q } = SAKURA_MAZE.watch, half = thick / 2;
  return curveRuns().map(({ id, segs }, k) => {
    const mine = level.solids.filter((s) => (s as { runLineId?: string }).runLineId === id);
    const topAt = (x: number, z: number): number => Math.min(...mine.filter(({ box: b, slideTop }) => slideTop && x > b.min.x - 0.02 && x < b.max.x + 0.02 && z > b.min.z - 0.02 && z < b.max.z + 0.02).map(({ box: b }) => b.max.y));
    // (a piece's reach towards the trail, from its middle: the corner of its box that stands out farthest)
    const out = segs.map(([a, b]) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), n: P2 = [-dz / l, dx / l]; return { a, b, n, m: (Math.abs(dx) / 2 + half) * Math.abs(n[0]) + (Math.abs(dz) / 2 + half) * Math.abs(n[1]) + BODY * (Math.abs(n[0]) + Math.abs(n[1]) - 1) + EDGE }; });
    const pts = [...out.map((o, i) => ({ at: o.a, p: out[Math.max(0, i - 1)], o })), { at: out.at(-1)!.b, p: out.at(-1)!, o: out.at(-1)! }].map(({ at, p, o }) => {
      const m = Math.max(p.m, o.m), nx = p.n[0] + o.n[0], nz = p.n[1] + o.n[1], l = Math.hypot(nx, nz);
      return { x: at[0] + (nx / l) * m, z: at[1] + (nz / l) * m, topY: topAt(at[0], at[1]) };
    });
    if (k === 0) {
      while (pts.length && pts.at(-1)!.z > q.z0 - 0.3) pts.pop();
      for (const { box: b } of mine.filter((s) => s.tag === 'camp-watch-cap').sort((s, o) => s.box.min.z - o.box.min.z)) for (const z of [b.min.z + 0.02, b.max.z - 0.02]) pts.push({ x: q.x - EDGE, z: Math.min(z, q.z1 - 0.5), topY: b.max.y });
    }
    return { id, side: 1 as const, pts: pts.map(({ x, z, topY }) => ({ x: mm(x), z: mm(z), topY: mm(topY) })).filter((p, i, all) => !i || Math.hypot(p.x - all[i - 1].x, p.z - all[i - 1].z) > 0.01) };
  });
}

/** `plant`: 'before', it is never built, the wood is only planted round it; 'after', it is built, and does not count while the wood is planted */
interface WatchPiece { box: Box3; tag: string; slide: boolean; plant?: 'before' | 'after'; /** the line he can run along on it (`fenceLines`) */ line?: string }
/** the watchtower camp's solids on this ground, and the height of the tower's floor */
function watchPieces(P: Parts): { floor: number; pieces: WatchPiece[] } {
  const K = SAKURA_MAZE.watch, pieces: WatchPiece[] = [];
  const put = (tag: string, slide: boolean, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, plant?: WatchPiece['plant']) => { pieces.push({ box: box3(x0, y0, z0, x1, y1, z1), tag, slide, ...(plant ? { plant } : {}) }); };
  /** from under the ground to `high` over it */
  const stand = (tag: string, high: number, x0: number, z0: number, x1: number, z1: number) => { const g = P.range(x0, z0, x1, z1); put(tag, true, x0, g.min - K.foot, z0, x1, g.max + high, z1); };

  const t = K.tower, foot = P.range(K.stair.x0, K.stair.z0, K.stair.x0, K.stair.z1).min, floor = mm(Math.max(foot + K.floor.up, P.range(t.x0, t.z0, t.x1, t.z1).max + K.floor.least)), under = floor + K.roof.under;
  for (const x of [t.x0, t.x1 - K.post]) for (const z of [t.z0, t.z1 - K.post]) put('camp-watch-post', false, x, P.range(x, z, x + K.post, z + K.post).min - K.foot, z, x + K.post, under, z + K.post);
  put('camp-watch-floor', false, t.x0, floor - K.floor.thick, t.z0, t.x1, floor, t.z1);
  put('camp-watch-base', false, t.x0 + K.post, P.range(t.x0, t.z0, t.x1, t.z1).min - K.foot, t.z0 + K.post / 2, t.x1 - K.post, floor - K.floor.thick, t.z1 - K.post / 2);
  put('camp-watch-roof', false, t.x0, under, t.z0, t.x1, floor + K.roof.top, t.z1);

  // (even treads from the lowest ground at its foot, each solid down into the ground)
  const s = K.stair, y0 = foot, risers = Math.ceil((floor - y0) / (s.riser - 0.002)), tread = (s.x1 - s.x0) / (risers - 1);
  for (let i = 0; i < risers - 1; i++) {
    const [x0, x1] = [s.x0 + tread * i, s.x0 + tread * (i + 1)], top = y0 + ((floor - y0) * (i + 1)) / risers;
    put('camp-watch-stair', false, x0, Math.min(P.range(x0, s.z0, x1, s.z1).min, top) - K.foot, s.z0, x1, top, s.z1);
  }

  // (the second flight: landing, treads, and the place to turn, which is two boxes round the tower's corner at one height)
  if (SAKURA_STEPS_ON.on) {
    const q = K.steps, rise = K.roof.top / q.risers;
    const solid = (up: number, x0: number, z0: number, x1: number, z1: number) => put('camp-watch-steps', false, x0, Math.min(P.range(x0, z0, x1, z1).min, floor) - K.foot, z0, x1, mm(floor + rise * up), z1, 'after');
    solid(0, q.x0, t.z1, t.x0, q.z1);
    for (let i = 1; i < q.risers - 1; i++) solid(i, t.x0 + q.tread * (i - 1), t.z1, t.x0 + q.tread * i, q.z1);
    solid(q.risers - 1, t.x0 + q.tread * (q.risers - 2), t.z1, q.x1, q.z1);
    solid(q.risers - 1, t.x1, q.z0, q.x1, t.z1);
  }

  // (a piece is the box round two neighbouring points of the line, so each shares a whole post's width with the next)
  const half = K.palisade.thick / 2, [ox, oz, clear] = K.opening;
  const fence = (line: readonly P2[], gap: boolean) => {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]], x0 = Math.min(a[0], b[0]) - half, x1 = Math.max(a[0], b[0]) + half, z0 = Math.min(a[1], b[1]) - half, z1 = Math.max(a[1], b[1]) + half;
      if (gap && boxD(box3(x0, 0, z0, x1, 0, z1), ox, oz) < clear) continue;
      // STAYS SHEDDING (`slideTop`): the Movement Audit's flown margins under `king-wall`, 16.25 m (#3568), are 3.11 m alone and 3.05 m launched off a red, less than 3.60 m
      stand('camp-watch-palisade', K.palisade.high, x0, z0, x1, z1);
      if (gap && inStraight([(x0 + x1) / 2, (z0 + z1) / 2])) pieces[pieces.length - 1].plant = 'before';
      else if (gap) pieces[pieces.length - 1].line = curveRuns().find(({ segs }) => segs.some(([p]) => p === a || (p[0] === a[0] && p[1] === a[1])))?.id;
    }
  };
  fence(watchCurve(), true);
  fence(inSteps([[K.straight.jamb[0], K.straight.z1 + half], K.straight.jamb], K.palisade.step), false);
  // (the straight one: each piece a wall he can run along, up to `cap` under its top, and over that one that sheds him)
  const q = K.straight, way = inSteps(sakuraTrail().filter(([x, z]) => z > -99 && z < q.z1 && x > 53), 0.4), run = (x0: number, z0: number, x1: number, z1: number) => {
    const g = P.range(x0, z0, x1, z1), [ex, ez] = SAKURA_MAZE.camps.hollow.men[2].at;
    let top = g.max + K.palisade.high;
    // (as high as her line to him runs over this piece: where the line from her to a place on the path crosses it in plan, at its end nearer to him)
    for (const [px, pz] of way) {
      const dx = px - ex, dz = pz - ez, tx = [(x0 - 0.3 - ex) / dx, (x1 + 0.3 - ex) / dx].sort((a, b) => a - b), tz = [(z0 - ez) / dz, (z1 - ez) / dz].sort((a, b) => a - b), from = Math.max(tx[0], tz[0], 0), to = Math.min(tx[1], tz[1], 1);
      if (from < to) top = Math.max(top, Math.max(...[from, to].map((t) => floor + q.eye + (P.hf.height(px, pz) + q.tall - floor - q.eye) * t)));
    }
    top = mm(top);
    // (on the line's leg `camp-watch-run` stays `slideTop` so `FENCE_LINES[0]` takes the run round the curve — `camp-watch-cap` above it is open so he catches & stands on the top)
    put('camp-watch-run', x0 === q.x, x0, g.min - K.foot, z0, x1, top - q.cap, z1, 'after');
    put('camp-watch-cap', true, x0, top - q.cap, z0, x1, top, z1, 'after'); // (cap of the curved fence, not the tower: keeps the leap over the fence onto the bandit clear)
    // (the leg by the approach goes on the first curve's line: one run from the one onto the other, and one face)
    if (x0 === q.x) for (const w of pieces.slice(-2)) w.line = FENCE_LINES[0];
  };
  for (const [from, to, along] of [[q.z0, q.z1 + 2 * half, true], [q.x0, q.x, false]] as const) {
    const n = Math.round((to - from) / q.piece);
    for (let i = 0; i < n; i++) { const a = mm(from + ((to - from) * i) / n), b = mm(from + ((to - from) * (i + 1)) / n); if (along) run(q.x, a, q.x + 2 * half, b); else run(a, q.z1, b, q.z1 + 2 * half); }
  }
  const [a, b] = K.screen;
  fence(inSteps([[a[0] + half, a[1]], [b[0] - half, b[1]]], K.palisade.step), false);
  // STAYS SHEDDING (`slideTop`): the Movement Audit's flown margin under `king-wall`, 16.25 m (#3568), is 3.23 m alone, less than 3.60 m
  for (const [x, z] of K.carts) stand('camp-watch-cart', K.cart.high, x - K.cart.x / 2, z - K.cart.z / 2, x + K.cart.x / 2, z + K.cart.z / 2);
  return { floor, pieces };
}

/** the middle of the watchtower's floor, in plan */
const towerMiddle = (): P2 => { const t = SAKURA_MAZE.watch.tower; return [(t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2]; };
export function journeySakuraMaze(ctx: JourneyCtx): LegStructures {
  const S = SAKURA_MAZE;
  const P = new Parts(ctx.terrain, 1, S.group);
  const h = (x: number, z: number) => P.hf.height(x, z);
  const at = ([x, z]: P2): Vec3 => ({ x, y: h(x, z), z });
  const preBank = SAKURA_BANK_BEFORE.get(ctx.terrain);
  const hs = (x: number, z: number) => (preBank ? preBank.hf.height(x, z) : h(x, z));
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(hs(x + 1, z) - hs(x - 1, z), hs(x, z + 1) - hs(x, z - 1)) / 2) * 180) / Math.PI;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([a, b]) => !!phys.waterAt(x + a, z + b));
  const trail = sakuraTrail();
  const sides = Object.values(S.sides);
  const rounds = Object.values(S.clearings);
  /** metres from the edge of the nearest trail, side trail or clearing (negative: on it) */
  const edge = (x: number, z: number) => Math.min(lineD(trail, x, z) - S.width / 2, lineD(S.approach, x, z) - S.width / 2, ...sides.map((l) => lineD(l, x, z) - S.sideWidth / 2), ...rounds.map(([a, b, r]) => Math.hypot(a - x, b - z) - r));
  const rng = new Rng(ctx.seed * 7753 + 29);

  /** the bamboo gives way: first single cherries among the canes, then single canes among the cherries, then only blossom */
  const turned = (z: number, [a, b]: P2) => rng.next() < (z - a) / (b - a);

  // --- the trail and its side trails, drawn
  P.out.paths.push({ id: 'sakura-maze', width: S.width, surface: 'earth', main: true, points: trail.map(at) });
  for (const [id, line] of Object.entries(S.sides)) P.out.paths.push({ id: `sakura-${id}`, width: S.sideWidth, surface: 'earth', points: smoothWay(line).map(at) });

  // --- cleared: whatever stood on the trail and in the clearings, and the bamboo that gives way beside them
  const seen = new Set<string>();
  const clear = (x: number, z: number, half: number, rocks = false) => {
    const key = `${Math.round(x / 2)},${Math.round(z / 2)},${half},${rocks}`;
    if (!seen.has(key)) seen.add(key), P.clear(x - half, z - half, x + half, z + half, { trees: true, undergrowth: true, zones: true, ...(rocks ? { rocks: true, outcrops: true } : {}) });
  };
  for (const [x, z] of [...trail, ...sides.flatMap((l) => smoothWay(l))]) clear(x, z, 3.2);
  for (const [x, z, r] of rounds) clear(x, z, r);
  // (the valley's scattered boulders too, where they stand on the trail, a shrine or a fight: they differ from seed to seed. The two
  // round rocks by the bridge, which the user knows, are off all of these and stay)
  for (const [x, z] of trail) clear(x, z, 2.6, true);
  for (const { tag, shape, box: b } of ctx.ground.solids) {
    if (tag !== 'rock' || shape !== 'cylinder' || b.max.x < 0 || b.min.x > 130 || b.max.z < S.from || b.min.z > -56) continue;
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; // (a big one by its edge: it leans in from farther off)
    if (lineD(trail, x, z) - (b.max.x - b.min.x) / 2 < 2.4) P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, rocks: true });
  }
  // (nor a boulder a player could leap from over the wall: its top keeps the wall's rule, or it goes. By its nearest stretch)
  const steps = (b: Box3): boolean => {
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    if (z < KING_WALL.runs[0].run[1] - KING_WALL.reach || z > -58 || x < (z < -84 ? 28 : 24) || (z < -170.2 && x < 14)) return false;
    return KING_WALL.runs.some(({ run: [a, c, d, e], top }) => { const m = segD(x, z, [a, c], [d, e]) - (b.max.x - b.min.x) / 2; return m < KING_WALL.reach && b.max.y + KING_WALL.over - (m > KING_WALL.within ? KING_WALL.farther : 0) > top; });
  };
  for (const { tag, box: b } of ctx.ground.solids) {
    if (tag !== 'rock' || !steps(b)) continue;
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, rocks: true });
  }
  for (const name of ['camp1', 'camp2', 'hollow', 'court', 'half', 'gateCache'] as const) { const [x, z, r] = S.clearings[name]; clear(x, z, r, true); }

  // (and round every piece of the watchtower camp; a big boulder by its edge, as on the trail)
  const watch = watchPieces(P);
  for (const { box: b } of watch.pieces) P.clear(b.min.x - 2, b.min.z - 2, b.max.x + 2, b.max.z + 2, { trees: true, undergrowth: true, zones: true, rocks: true, outcrops: true });
  for (const { tag, shape, box: b } of ctx.ground.solids) {
    if (tag !== 'rock' || shape !== 'cylinder') continue;
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    if (watch.pieces.some((q) => boxD(q.box, x, z) - (b.max.x - b.min.x) / 2 < S.watch.free)) P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, rocks: true });
  }

  for (const d of ctx.ground.decor) {
    if (d.kind !== 'bamboo' || d.pos.x < 20 || d.pos.x > 116 || d.pos.z < S.turns.cane[0] || d.pos.z > -60) continue;
    if (edge(d.pos.x, d.pos.z) < S.cherry.far && turned(d.pos.z, S.turns.cane)) P.clear(d.pos.x - 0.01, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.z + 0.01, { trees: true, undergrowth: true, zones: false });
  }

  // (the stream's own reeds keep to its shoulders for the last 12 m, so the grate is plain to see from the water)
  for (const d of ctx.ground.decor)
    if (d.kind === 'reeds' && d.pos.z < S.water.z1 + 1 && d.pos.z > S.water.z0 - 12.5 && d.pos.x > S.water.wall[0] && d.pos.x < S.water.wall[1]) P.clear(d.pos.x - 0.01, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.z + 0.01, { trees: false, undergrowth: true, zones: false });

  // --- solids that were there and stay, and the ones this file stands
  const goes = (b: Box3) => P.out.clear.some((c) => { const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; return x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z; });
  const standing = ctx.ground.solids.filter((s) => !(s.tag === 'trunk' && goes(s.box)) && s.box.max.x > 0 && s.box.min.x < 130 && s.box.max.z > -262 && s.box.min.z < -60).map((s) => s.box);
  const preRemoved = (preBank?.removed ?? []).filter((s) => !(s.tag === 'trunk' && goes(s.box)) && s.box.max.x > 0 && s.box.min.x < 130 && s.box.max.z > -262 && s.box.min.z < -60).map((s) => s.box);
  const clearOf = (x: number, z: number, m: number) =>
    standing.every((b) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) > m) &&
    preRemoved.every((b) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) > m);
  const wall = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, tag: string) => {
    const s = P.solid(box3(x0, y0, z0, x1, y1, z1), tag === 'sakura-water-grate' ? 'wood' : 'stone', { tag, group: S.group });
    s.climbable = false;
    standing.push(s.box);
  };
  /** … and a piece of the wall nobody can rest on */
  const slide = (b: Box3, tag: string) => {
    const s = P.solid(b, 'stone', { tag, group: S.group });
    Object.assign(s, { climbable: false, slideTop: true });
    standing.push(s.box);
  };
  const W = KING_WALL, half = W.thick / 2;
  {
    const w = S.water, m = (w.z0 + w.z1) / 2;
    wall(w.wall[0], w.open[0], w.z0, w.z1, w.y0, w.top, 'sakura-water-wall');
    wall(w.open[1], w.wall[1], w.z0, w.z1, w.y0, w.top, 'sakura-water-wall');
    wall(w.open[0], w.open[1], w.z0, w.z1, w.arch, w.top, 'sakura-water-wall');
    wall(w.open[0], w.open[1], m - 0.2, m + 0.2, w.y0, w.arch, 'sakura-water-grate');
    // THIS PIECE CLOSES THE MAZE AT THE STREAM (Movement Audit, 2026-12-23: with it 0 of 12,000 tries get in, without it 2,055: his feet reach 8.5, the
    // masonry's top is at 8.25). It looks like the arch's upper wall and is easily taken for show. The same over the toll gate, below
    slide(box3(w.wall[0], w.top, m - half, w.wall[1], W.overGate, m + half), 'king-wall');
    const t = S.toll, n = (t.x0 + t.x1) / 2;
    wall(t.x0, t.x1, t.wall[0], t.open[0], t.y0, t.top, 'sakura-toll-wall');
    wall(t.x0, t.x1, t.open[1], t.wall[1], t.y0, t.top, 'sakura-toll-wall');
    wall(t.x0, t.x1, t.open[0], t.open[1], t.arch, t.top, 'sakura-toll-wall');
    slide(box3(n - half, t.top, t.wall[0], n + half, W.overGate, t.wall[1]), 'king-wall');
    // (the masonry is thicker than the wall on it: its shoulders are no ledge either)
    for (const q of P.out.solids) if (q.tag === 'sakura-toll-wall' || q.tag === 'sakura-water-wall') q.slideTop = true;
  }
  for (const { run: [x0, z0, x1, z1], top } of W.runs) {
    const flat = z0 === z1; // (it runs along x; a step's ends reach to the outer face of the runs it joins)
    const [a, b, c, d] = flat ? [x0 - (x0 < 0 || x0 === 24 || x0 === 28 || x0 === 32 ? half : 0), z0 - half, x1 + (x1 === 32 || x1 === 28 || x1 === 37.5 ? half : 0), z1 + half] : [x0 - half, z0, x1 + half, z1];
    slide(box3(a, P.range(a, b, c, d).min - W.foot, b, c, top, d), 'king-wall');
  }
  // (a tower is three slabs side by side, so each cap keeps the slide-off rule's 1.5 m)
  for (const [x, z] of W.towers) {
    const r = W.tower.side / 2, step = W.tower.side / 3, top = mm(Math.max(...W.runs.filter(({ run: [a, b, c, d] }) => segD(x, z, [a, b], [c, d]) < 0.1).map((q) => q.top)) + W.tower.over);
    const y0 = P.range(x - r, z - r, x + r, z + r).min - W.foot;
    for (let k = 0; k < 3; k++) slide(box3(mm(x - r + step * k), y0, z - r, mm(x - r + step * (k + 1)), top + [0, 0.45, 0.2][k], z + r), 'king-wall');
  }
  // beside it no tree and no rock; and no loose boulder that would be a step up it
  for (const { run: [x0, z0, x1, z1] } of W.runs) P.clear(x0 - W.clear, z0 - W.clear, x1 + W.clear, z1 + W.clear, { trees: true, undergrowth: false, zones: true, rocks: true, outcrops: true });
  for (const q of ctx.ground.solids) {
    if ((q.tag !== 'rock' && q.tag !== 'outcrop') || q.box.max.y > 24 || q.box.min.x < 20 || q.box.max.x > 116 || q.box.max.z < -205 || q.box.min.z > -60) continue;
    const x = (q.box.min.x + q.box.max.x) / 2, z = (q.box.min.z + q.box.max.z) / 2;
    if (W.runs.some(({ run: [a, b, c, d], top }) => { const m = segD(x, z, [a, b], [c, d]) - (q.box.max.x - q.box.min.x) / 2; return m < W.reach && q.box.max.y - (m > W.within ? W.farther : 0) > top - W.over + 1e-6; }))
      P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, rocks: true, outcrops: true });
  }

  // --- the watchtower camp: up before the cherries, so the wood grows round it
  for (const { box, tag, slide: off, plant, line } of watch.pieces) {
    if (plant === 'before') { standing.push(box); continue; }
    const s = P.solid(box, 'wood', { tag, group: S.group });
    if (off) Object.assign(s, { climbable: false, slideTop: true, ...(tag === 'camp-watch-cart' ? { runSide: true } : {}) });
    if (line) Object.assign(s, { runLineId: line });
    // (the roof, and the place to turn beside it, one riser under it: a heavy blow or a rush carries a bandit over the rim, the Mechanics Lead b7914a6f)
    const W = S.watch, turn = watch.floor + (W.roof.top * (W.steps.risers - 1)) / W.steps.risers;
    if (tag === 'camp-watch-roof' || (tag === 'camp-watch-steps' && box.max.y > turn - 0.01)) s.throwOff = true;
    if (plant !== 'after') standing.push(s.box);
  }
  // (the second flight and the straight fence do not count while the wood is planted: every tree draws from the same dice, so one tree refused beside them would move every tree after it, in the whole maze, and the
  // user likes the wood as it is. What stands too near to them goes afterwards)
  const flight = watch.pieces.filter((q) => q.plant === 'after'), camp = watch.pieces.filter((q) => q.plant !== 'after');
  const offWatch = (x: number, z: number, m: number) => camp.every((q) => boxD(q.box, x, z) > m);
  const tower = towerMiddle();
  /** no trunk here: it would crowd the camp's solids, or its crown would hide the tower from the path */
  const spoilsWatch = (x: number, z: number) => !offWatch(x, z, S.watch.trunk) || S.watch.views.some((p) => segD(x, z, p, tower) < S.watch.view);

  // --- the ford's three wait in the canes themselves: the leafy screens before them made no sense from the trail (the user)
  const waiting: P2[] = [[55.536, -228.86], [56.722, -224.632], [57.591, -221.688]];
  for (const d of ctx.ground.decor)
    if (d.kind === 'grass' && d.tag === 'shrub' && d.scale >= 2 && waiting.some(([x, z]) => Math.hypot(d.pos.x - x, d.pos.z - z) < 2.2)) P.clear(d.pos.x - 0.01, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.z + 0.01, { trees: false, undergrowth: true, zones: false });
  for (const [x, z] of waiting)
    for (let k = 0; k < 26; k++) {
      const a = Math.atan2(63 - x, 0) + rng.range(-1.25, 1.25), m = rng.range(0.95, 2.1);
      P.decor('bamboo', x + Math.sin(a) * m, z + Math.cos(a) * m, { scale: rng.range(0.9, 1.1), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'cane' });
    }

  // --- the cherries: packed along both sides, round solid trunks nobody can stand on
  /** (between a trunk and a rock face he slides down, he would jam: none within a metre and its radius of ground too steep to stand on) */
  const byFace = (x: number, z: number) => [0.75, 1.15, S.cherry.face].some((m) => Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).some((a) => slope(x + Math.cos(a) * m, z + Math.sin(a) * m) > 52));
  const cherries: P2[] = [];
  /** the tree's front (+z of its own) to the nearest path or fight: World Art 2 lifts the blossom on that side */
  const faces = (x: number, z: number) => {
    let to: P2 = trail[0], d = Infinity;
    for (const q of [...trail, ...S.approach, ...sides.flat()]) { const m = Math.hypot(q[0] - x, q[1] - z); if (m < d) [d, to] = [m, q]; }
    for (const [a, b, r] of rounds) { const m = Math.hypot(a - x, b - z) - r; if (m < d) [d, to] = [m, [a, b]]; }
    return Math.atan2(to[0] - x, to[1] - z);
  };
  /** … and how high each one's solid trunk stands over its foot */
  const tops: number[] = [];
  const cherry = (px: number, pz: number, scale: number, first: boolean, top = 1.8) => {
    const [x, z] = [mm(px), mm(pz)];
    const seed = rng.int(1, 1 << 30);
    const r = trunkRadius(first, scale, seed);
    const y = h(x, z);
    cherries.push([x, z]);
    tops.push(top);
    P.decor('blossom', x, z, { y, scale, seed, yaw: faces(x, z), tag: first ? 'sakura-trail' : 'sakura-wall' });
    const s = P.solid(box3(x - r, y - 0.6, z - r, x + r, y + top, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' });
    Object.assign(s, { climbable: false, slideTop: true }); // (its top is inside the drawn tree: never a place to stand or a hold)
    standing.push(s.box);
  };
  for (const [x, z] of S.bait) cherry(x, z, 1.05, true);
  const views = trail.flatMap((p, i) => {
    const a = trail[Math.max(0, i - 3)], b = trail[Math.min(trail.length - 1, i + 3)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const along = [-1, 1].map((s) => [p, [p[0] + (s * (b[0] - a[0]) * S.camera.back) / l, p[1] + (s * (b[1] - a[1]) * S.camera.back) / l]] as const);
    return along;
  });
  // (in a bend he looks across it, to where the path goes next: the camera then hangs off the trail's line)
  const across = trail.flatMap((p, i) => {
    const q = trail[i + S.camera.ahead];
    if (!q) return [];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [[p, [p[0] - ((q[0] - p[0]) * S.camera.back) / d, p[1] - ((q[1] - p[1]) * S.camera.back) / d]] as const];
  });
  const inView = (x: number, z: number) => views.some(([a, b]) => segD(x, z, a, b) < S.camera.clear) || across.some(([a, b]) => segD(x, z, a, b) < S.camera.across);
  const entries = S.behind.fights.map((name) => {
    const [a, b, radius] = S.clearings[name];
    // (the trail runs into the yard and the court: he comes in along it. It passes beside the two camps: he turns off it at its
    // nearest point, toward the fire)
    const into = trail.findIndex(([x, z], i) => i >= 4 && Math.hypot(x - a, z - b) < radius + 1);
    const at = into > 0 ? trail[into] : trail.reduce((p, q) => (Math.hypot(q[0] - a, q[1] - b) < Math.hypot(p[0] - a, p[1] - b) ? q : p));
    const [dx, dz] = into > 0 ? [trail[into - 4][0] - at[0], trail[into - 4][1] - at[1]] : [at[0] - a, at[1] - b];
    const l = Math.hypot(dx, dz);
    return { at, to: [dx / l, dz / l] as P2 };
  });
  const behindFight = (x: number, z: number) => entries.some(({ at: p, to }) => {
    const along = (x - p[0]) * to[0] + (z - p[1]) * to[1];
    if (along > 0 && Math.hypot(x - p[0], z - p[1]) < S.behind.back && along > S.behind.turn * Math.hypot(x - p[0], z - p[1])) return true; // (he turns to his foe: a wide fan, not only the strip)
    return along > -2 && along < S.behind.back && Math.abs((x - p[0]) * to[1] - (z - p[1]) * to[0]) < S.behind.half + S.behind.open * Math.max(0, along);
  });
  const plantable = (x: number, z: number) => z > S.turns.blossom[0] && z < -62 && x > 26 && x < 116 && wallD(x, z) > S.cherry.wall + 0.6 && (x > 33 || z > -112) && S.open.every(([a, b, r]) => Math.hypot(a - x, b - z) > r) && slope(x, z) < S.cherry.slope;
  const points = (step: number): P2[] => {
    const out: [number, number, number][] = [];
    for (let z = S.turns.blossom[0]; z < -62; z += step) for (let x = 26; x < 116; x += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next()]);
    return out.sort((a, b) => a[2] - b[2]).map(([x, z]) => [x, z] as const);
  };
  /** the insides of the bends: a trunk stands `cherry.inside` metres off the trail's edge there, so none fills the frame as he turns */
  const bends = trail.flatMap((p, i) => {
    if (i < 4 || i > trail.length - 5) return [];
    const a = trail[i - 4], b = trail[i + 4];
    const cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
    const radius = (Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]) * Math.hypot(b[0] - a[0], b[1] - a[1])) / (2 * Math.abs(cross) || 1e-9);
    if (radius > S.cherry.bend) return [];
    const m: P2 = [(a[0] + b[0]) / 2 - p[0], (a[1] + b[1]) / 2 - p[1]], l = Math.hypot(...m) || 1;
    return [{ p, to: [m[0] / l, m[1] / l] as P2 }];
  });
  const crowdsBend = (x: number, z: number) => bends.some(({ p, to }) => (x - p[0]) * to[0] + (z - p[1]) * to[1] > 0 && Math.hypot(x - p[0], z - p[1]) < S.width / 2 + S.cherry.inside);
  // --- one in every line of sight that must not be: camp 2 to the camp in the hollow and to the cache before the gate (planted
  // before the wood, which then grows round them: afterwards no gap was left that would hold one)
  const men = (k: 'camp2' | 'hollow') => S.camps[k].men.filter((m) => !m.on).map((m) => m.at as P2); // (she stands too high for a trunk to hide, and 39 m off)
  // (on a slope the line may pass over a trunk or under its foot: only one that it meets counts)
  for (const from of men('camp2')) for (const to of [...men('hollow'), S.caches.gate]) {
    const run = Math.hypot(to[0] - from[0], to[1] - from[1]), [ux, uz] = [(to[0] - from[0]) / run, (to[1] - from[1]) / run];
    const [ya, yb] = [hs(...from) + 1.55, hs(...to) + (to === S.caches.gate ? 1.2 : 1.55)];
    const meets = (x: number, z: number, top: number) => {
      const s = (x - from[0]) * ux + (z - from[1]) * uz, over = ya + ((yb - ya) * s) / run - hs(x, z);
      return s > 0.5 && s < run - 0.5 && segD(x, z, from, to) < 0.3 && over > -0.4 && over < top - 0.15;
    };
    if (cherries.some(([x, z], i) => meets(x, z, tops[i]))) continue;
    // (where the ground dips between them the line runs over a common trunk, on seeds 5 and 11: there a taller one, still inside the drawn tree)
    for (const top of [1.8, 2.2]) {
      let best: [number, P2] | null = null;
      for (let t = 0.1; t < 0.91; t += 0.01) for (const off of [0, -0.12, 0.12, -0.24, 0.24]) {
        const [x, z] = [from[0] + ux * run * t - uz * off, from[1] + uz * run * t + ux * off], room = Math.min(...cherries.map(([a, b]) => Math.hypot(a - x, b - z)));
        if (!meets(x, z, top) || room < 2.3 || edge(x, z) < S.cherry.near || !plantable(x, z) || wet(x, z, 1.1) || inView(x, z) || behindFight(x, z) || !clearOf(x, z, 0.8) || spoilsWatch(x, z) || byFace(x, z)) continue;
        if (!best || room > best[0]) best = [room, [x, z]];
      }
      if (best) { cherry(best[1][0], best[1][1], 1.1, edge(...best[1]) < S.cherry.first, top); break; }
    }
  }
  for (const [x, z] of points(0.8)) {
    const e = edge(x, z);
    if (e < S.cherry.near || e > S.cherry.far || !plantable(x, z) || wet(x, z, 1.1) || inView(x, z) || crowdsBend(x, z) || behindFight(x, z) || !clearOf(x, z, S.cherry.clear) || spoilsWatch(x, z) || byFace(x, z)) continue;
    if (cherries.some(([a, b]) => Math.hypot(a - x, b - z) < S.cherry.space) || !turned(z, S.turns.blossom)) continue;
    cherry(x, z, rng.range(S.cherry.scale[0], S.cherry.scale[1]), e < S.cherry.first);
  }
  // --- the undergrowth: dark and thick beside the path
  /** ground without growth: `finishSakuraMaze` enters it so */
  const onOpen = (x: number, z: number) => S.growth.clear.some(([a, b, r]) => Math.hypot(a - x, b - z) <= r) || lineD(trail, x, z) <= S.growth.trailHalf || sides.some((l) => lineD(l, x, z) <= S.growth.trailHalf);
  for (const [x, z] of points(S.under.step)) {
    const e = edge(x, z);
    if (z < S.from || e < S.under.near || e > S.under.far || !plantable(x, z) || wet(x, z, 0.4) || !clearOf(x, z, 0.4) || !offWatch(x, z, S.watch.free)) continue;
    // (what would hide a man stands in the growth, never on ground the level calls open: there a fern, by the same dice, or the hidden path's white strikes out of the leaves, the Mechanics Lead 103724ee)
    const tall = rng.chance(0.55), size = tall ? rng.range(1.5, 2.5) : rng.range(0.9, 1.4), low = tall && onOpen(x, z);
    P.decor('grass', x, z, { scale: low ? 0.9 + (size - 1.5) / 2 : size, seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: tall && !low ? 'shrub' : 'fern' });
  }
  if (flight.length) {
    const near = (x: number, z: number, m: number) => flight.some((q) => boxD(q.box, x, z) <= m), tree = (tag?: string) => tag === 'sakura-trail' || tag === 'sakura-wall';
    const gone = new Set(P.out.decor.filter(({ tag, pos: { x, z } }) => (tree(tag) ? near(x, z, Math.max(S.watch.trunk, S.cherry.clear)) : (tag === 'shrub' || tag === 'fern') && near(x, z, S.watch.free))));
    const bare = [...gone].filter((d) => tree(d.tag));
    P.out.decor = P.out.decor.filter((d) => !gone.has(d));
    P.out.solids = P.out.solids.filter((s) => s.tag !== 'trunk' || !bare.some((d) => Math.hypot((s.box.min.x + s.box.max.x) / 2 - d.pos.x, (s.box.min.z + s.box.max.z) / 2 - d.pos.z) < 0.02));
  }
  // (a cherry in the line from the way to the first heavy goes, afterwards too, for the same dice: on grounds 2, 4 and 11 of the first twelve one stands there)
  const hides = P.out.solids.filter((s) => s.tag === 'trunk' && segD((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, S.heavy.seen, S.heavy.at) < (s.box.max.x - s.box.min.x) / 2 + 0.1);
  if (hides.length) {
    const at = (x: number, z: number) => hides.some(({ box: b }) => Math.hypot((b.min.x + b.max.x) / 2 - x, (b.min.z + b.max.z) / 2 - z) < 0.02);
    P.out.solids = P.out.solids.filter((s) => !hides.includes(s));
    P.out.decor = P.out.decor.filter((d) => !((d.tag === 'sakura-trail' || d.tag === 'sakura-wall') && at(d.pos.x, d.pos.z)));
  }
  // --- the edge stones and the lanterns that lead round the bends
  for (let i = 2; i < trail.length - 2; i += 2)
    for (const s of [-1, 1]) {
      const a = trail[i - 1], b = trail[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const x = trail[i][0] + (s * (b[1] - a[1]) * 1.95) / l + rng.range(-0.15, 0.15), z = trail[i][1] - (s * (b[0] - a[0]) * 1.95) / l + rng.range(-0.15, 0.15);
      if (rng.next() < 0.8 && !wet(x, z, 0.2) && edge(x, z) > -0.1) P.decor('rock', x, z, { scale: rng.range(0.3, 0.5), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'path-edge' });
    }
  // (each at the path's edge, never on it: pushed out from the nearest point of the trail as it is walked)
  for (const [x, z, own] of S.lanterns) {
    const near = trail.reduce((p, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(p[0] - x, p[1] - z) ? q : p)), k = trail.indexOf(near), m = Math.hypot(x - near[0], z - near[1]);
    const a = trail[Math.max(0, k - 1)], b = trail[Math.min(trail.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, side = (x - near[0]) * (b[1] - a[1]) - (z - near[1]) * (b[0] - a[0]) < 0 ? -1 : 1;
    const out = own ?? S.width / 2 + 1;
    P.decor('stoneLantern', m < out ? near[0] + (side * (b[1] - a[1]) * out) / l : x, m < out ? near[1] - (side * (b[0] - a[0]) * out) / l : z, {});
  }

  // --- the camps
  for (const [key, c] of Object.entries(S.camps)) {
    if (c.fire) P.decor('campfire', c.fire[0], c.fire[1], { scale: 0.8 });
    if (c.tent) P.decor('house', c.tent[0], c.tent[1], { scale: 0.6, yaw: 0.5, tag: 'bandit-tent' });
    P.out.squads.push({
      key: `SM-${key}`,
      members: c.men.map((m, i) => ({ id: c.ids[i], kind: 'ninja' as const, class: m.class ?? c.class, pos: m.on ? { ...at(m.at), y: watch.floor } : at(m.at), yaw: Math.atan2(m.face[0] - m.at[0], m.face[1] - m.at[1]), ...(m.rest ? { rest: m.rest } : {}) })),
    });
    P.out.checks.fights.push({ key: `SM-${key}`, x: c.men[0].at[0], z: c.men[0].at[1], ...(key === 'camp2' ? { stealth: true } : {}) });
  }

  // --- the hidden path behind the watchtower camp's fire (after everything, with dice of its own: nothing above moves)
  const rocks = ctx.ground.solids.filter((q) => (q.tag === 'rock' || q.tag === 'outcrop') && q.box.max.x > 20 && q.box.min.x < 54 && q.box.max.z > -97 && q.box.min.z < -57);
  if (SAKURA_HIDDEN_ON.on) plantHidden(P, {
    seed: ctx.seed, slope, edge, trunk: trunkRadius,
    worn: (x, z) => Math.min(lineD(trail, x, z) - S.width / 2, ...sides.map((l) => lineD(l, x, z) - S.sideWidth / 2)),
    // (its towers stand out of its line)
    wall: (x, z) => Math.min(wallD(x, z), ...KING_WALL.towers.map(([a, b]) => Math.max(Math.abs(x - a), Math.abs(z - b)) - KING_WALL.tower.side / 2 + KING_WALL.thick / 2)), watch: (x, z) => Math.min(...watch.pieces.map((q) => boxD(q.box, x, z))),
    rock: (x, z) => rocks.reduce((m, { shape, box: b }) => Math.min(m, shape === 'cylinder' ? Math.hypot((b.min.x + b.max.x) / 2 - x, (b.min.z + b.max.z) / 2 - z) - (b.max.x - b.min.x) / 2 : boxD(b, x, z)), Infinity),
    hidesTower: (x, z) => S.watch.views.some((p) => segD(x, z, p, tower) < S.watch.view),
  });
  // (and where the bamboo gives way to the cherries, in the same manner: sakuraBlend.ts)
  if (SAKURA_BLEND_ON.on) plantBlend(P, { ctx, slope, wet, edge, trunk: trunkRadius, plantable, inView, crowdsBend, byFace, faces, waiting, cherry: S.cherry });

  P.out.checks.road = trail.map(at);
  P.out.checks.roadWidth = S.width;
  return P.out;
}

/** THE KING'S WALL, ITS LAST PIECE: from the south run to the river arch (`KING_WALL.back`). A call of its own at the very end of `buildJourney`, for pieces are still built after the maze's last step, and each
 *  takes the next free number. It stands beside the wall's other pieces in the list, so the last solid stays the last */
export function closeKingWall(level: Level): void {
  const { back: { run: [x, z0, , z1], top, foot, id }, thick } = KING_WALL;
  if (level.solids.some((s) => s.id === id)) throw new Error(`the King's wall's last piece: solid ${id} is taken`);
  level.solids.splice(level.solids.map((s) => s.tag).lastIndexOf('king-wall') + 1, 0, { id, box: box3(x - thick / 2, foot, z0, x + thick / 2, top, z1), material: 'stone', tag: 'king-wall', group: SAKURA_MAZE.group, climbable: false, slideTop: true });
}

/** THE WATCHTOWER'S CROSSBEAMS: ledges he catches on the way up its outside (the user: "if you can jump and catch a ledge, then it's climbable — not sheer walls with no edges"; the Mechanics Lead fc8808a2) */
export const WATCH_BEAMS = {
  /** the first one's id; the others count down from it (-2600 is the south pond bridge's, the wood bridges end at -3099) */
  firstId: -3200,
  tag: 'camp-watch-beam',
  /** no step up the outside is higher: he jumps and catches 3.6 */
  step: 3,
  /** m out from the face: a mantle sets his middle 0.05 inside the edge, and half his body, 0.35, needs room before the wall */
  deep: 0.45,
  thick: 0.3,
} as const;

/** The beams, on the built level, from the tower's own pieces and the ground under them. Two sets, each at even heights between the lowest ground at its foot and the top over it: along the front, under the floor's edge and
 *  the last treads of the stair; and round the head of the second flight, south, east and north. A call of its own at the end of `buildJourney`, as `closeKingWall` is: no other solid changes its number */
export function addWatchBeams(level: Level): void {
  const { firstId, tag, step, deep, thick } = WATCH_BEAMS, hf = new Heightfield(level.terrain);
  const of = (what: string): Box3[] => level.solids.filter((s) => s.tag === `camp-watch-${what}`).map((s) => s.box);
  type Plan = readonly [x0: number, z0: number, x1: number, z1: number];
  const lowest = (plans: readonly Plan[]): number => {
    let low = Infinity;
    for (const [x0, z0, x1, z1] of plans) {
      const n = Math.ceil((x1 - x0) / 0.25), m = Math.ceil((z1 - z0) / 0.25);
      for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) low = Math.min(low, hf.height(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * k) / m));
    }
    return low;
  };
  const beams: Box3[] = [];
  /** as many as it takes from the lowest ground under `plans(-Infinity)` to `top`; `plans(y)`: where the one at height y runs */
  const lay = (top: number, plans: (y: number) => Plan[]): void => {
    const low = lowest(plans(-Infinity)), n = Math.ceil((top - low) / step - 1e-9);
    for (let i = 1; i < n; i++) { const y = mm(low + ((top - low) * i) / n); for (const [x0, z0, x1, z1] of plans(y)) beams.push(box3(mm(x0), mm(y - thick), mm(z0), mm(x1), y, mm(z1))); }
  };
  const [floor] = of('floor'), front = floor.min.z, foot = lowest([[floor.min.x, front - deep, floor.max.x, front]]);
  // (into the posts' depth, for the boards under the floor stand back that far; and along the treads that are more than a step up themselves)
  const west = Math.min(floor.min.x, ...of('stair').filter((b) => b.max.y - foot > step).map((b) => b.min.x));
  lay(floor.max.y, () => [[west, front - deep, floor.max.x, front + SAKURA_MAZE.watch.post / 2]]);

  const steps = of('steps');
  if (steps.length) {
    const top = Math.max(...steps.map((b) => b.max.y)), head = steps.filter((b) => b.max.y > top - 1e-6);
    const east = Math.max(...head.map((b) => b.max.x)), south = Math.min(...head.map((b) => b.min.z)), north = Math.max(...head.map((b) => b.max.z));
    // (on the north side only along those treads that stand higher than the beam)
    lay(top, (y) => [[floor.max.x, south - deep, east, south], [east, south - deep, east + deep, north + deep], [Math.min(...steps.filter((b) => b.max.y > y).map((b) => b.min.x)), north, east, north + deep]]);
  }
  const laid = beams.map((box, i): Solid => ({ id: firstId - i, box, material: 'wood', tag, group: SAKURA_MAZE.group }));
  for (const { id } of laid) if (level.solids.some((s) => s.id === id)) throw new Error(`the watchtower's beams: solid ${id} is taken`);
  // (beside the camp's other pieces, so the last solid stays the last)
  let last = level.solids.length - 1;
  while (last >= 0 && !level.solids[last].tag?.startsWith('camp-watch-')) last--;
  level.solids.splice(last + 1, 0, ...laid);
}

/** What only the assembly can do, once every piece is on (one call at the end of `buildJourney`): the old road ends at the glade
 *  and picks up again on the bridge; the Fort shrine and its lantern move behind the gate, before the bridge, and the
 *  bare checkpoint before the bridge moves half-way along the trail, bare; the ink caches are set; the toll bridge's gate is barred; the growth is laid. */
export function finishSakuraMaze(level: Level): void {
  const S = SAKURA_MAZE;
  const phys = new PhysicsWorld(level);
  const at = ([x, z]: P2): Vec3 => ({ x, y: phys.terrainHeight(x, z) + 0.02, z });
  // (the old road's edge stones go with it, before its line is cut short)
  const old = (level.paths ?? []).filter((p) => p.id === 'grove' || p.id === 'toll-road').map((p) => p.points.filter((q) => q.z > S.from).map((q) => [q.x, q.z] as const)).filter((l) => l.length > 1);
  level.decor = level.decor.filter((d) => !(d.tag === 'path-edge' && d.pos.z > S.from && old.some((l) => lineD(l, d.pos.x, d.pos.z) < 4) && lineD(sakuraTrail(), d.pos.x, d.pos.z) > S.width / 2 + 0.6));
  for (const p of level.paths ?? []) {
    if (p.id === 'grove') p.points = p.points.filter((q) => q.z <= S.from);
    if (p.id === 'toll-road') p.points = p.points.filter((q) => q.x <= S.trail[S.trail.length - 1][0] + 0.1);
  }
  const fort = level.checkpoints.find((c) => c.name === 'Fort shrine');
  const bare = level.checkpoints.find((c) => !c.shrine && Math.hypot(c.pos.x - 42, c.pos.z + 160) < 3);
  if (!fort || !bare) throw new Error('the sakura maze: the Fort shrine or the bare checkpoint before the bridge is not where it was');
  const lantern = level.decor.find((d) => d.tag === 'resume-shrine' && Math.hypot(d.pos.x - fort.pos.x, d.pos.z - fort.pos.z) < 4);
  const line = sakuraTrail();
  const facing = (p: P2) => { let k = 0; for (let i = 1; i < line.length; i++) if (Math.hypot(line[i][0] - p[0], line[i][1] - p[1]) < Math.hypot(line[k][0] - p[0], line[k][1] - p[1])) k = i; const q = line[Math.min(line.length - 1, k + 8)]; return mm(Math.atan2(q[0] - p[0], q[1] - p[1])); };
  const ids = S.shrineIds;
  if (fort.id !== ids.was || level.checkpoints.some((c) => c.id === ids.fort) || !level.checkpoints.some((c) => c.shrine && c.id === ids.to)) throw new Error('the sakura maze: the shrines are not numbered as they were');
  fort.id = ids.fort;
  level.retiredShrines = [...(level.retiredShrines ?? []), { id: ids.was, to: ids.to }];
  Object.assign(level, { runLines: [...((level as { runLines?: unknown[] }).runLines ?? []), ...fenceLines(level)] });
  fort.pos = at(S.shrines.fort); fort.yaw = mm(-Math.PI / 2); // (over the bridge, to the King: it stands behind the gate, where the trail has ended)
  bare.pos = at(S.caches.half); bare.yaw = facing(S.caches.half);
  level.pickups = [...(level.pickups ?? []), ...Object.entries(S.caches).map(([k, q]) => ({ id: S.cacheIds[k], leg: 1 as const, pos: at(q), kind: 'pip' as const }))];
  // (no perch over the lieutenant's camp to throw from: a boulder that stands more than `up` over his men within `reach` keeps its place and its
  // look, but its top sheds a body, as a trunk's does. The tall round rock the user knows is one)
  for (const q of level.solids) {
    if (q.tag !== 'rock' || q.slideTop) continue;
    const x = (q.box.min.x + q.box.max.x) / 2, z = (q.box.min.z + q.box.max.z) / 2;
    if (S.camps.lieutenant.men.some((m) => Math.hypot(m.at[0] - x, m.at[1] - z) < S.perch.reach && q.box.max.y - phys.terrainHeight(m.at[0], m.at[1]) > S.perch.up)) Object.assign(q, { slideTop: true, climbable: false });
  }
  if (lantern) lantern.pos = at([S.shrines.fort[0] + 0.6, S.shrines.fort[1] - 1.9]);
  const t = S.toll, c = S.court, mid = (t.x0 + t.x1) / 2, floor = phys.terrainHeight((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2);
  const keepers = Object.values(S.camps).filter((q) => q.keeper);
  const gate: BarredGate = { id: S.gateId, bar: [box3(mid - 0.2, t.y0, t.open[0], mid + 0.2, t.arch, t.open[1])], court: box3(c.x0, floor - 8, c.z0, c.x1, floor + 14, c.z1), groups: [S.heavy.group, ...keepers.map((q) => q.group)], keepers: true, only: [S.heavy.id, ...keepers.map((q) => q.ids[0])] };
  level.barredGates = [...(level.barredGates ?? []), gate];
  const growth: Growth = {
    id: 1 + Math.max(0, ...(level.growths ?? []).map((q) => q.id)),
    bounds: S.growth.bounds.map(([x, z]) => ({ x, z })),
    trails: ['sakura-maze', ...Object.keys(S.sides).map((id) => `sakura-${id}`)],
    trailHalf: S.growth.trailHalf,
    clearings: S.growth.clear.map(([x, z, radius]) => ({ pos: at([x, z]), radius })),
  };
  level.growths = [...(level.growths ?? []), growth];
  if (SAKURA_HIDDEN_ON.on) finishHidden(level, growth);
  // (the valley's own shrubs too: none that would hide a man on ground the growth leaves open)
  const lines = growth.trails.map((id) => level.paths!.find((p) => p.id === id)!.points.map((q): P2 => [q.x, q.z]));
  const open = (x: number, z: number) => lines.some((l) => lineD(l, x, z) <= S.growth.trailHalf) || growth.clearings!.some((q) => Math.hypot(q.pos.x - x, q.pos.z - z) <= q.radius);
  level.decor = level.decor.filter(({ kind, tag, scale, pos: { x, z } }) => !(kind === 'grass' && tag === 'shrub' && scale >= 1.45 && x > 24 && x < 116 && z > S.from && z < -60 && open(x, z)));
}
