// THE SAKURA MAZE BEFORE THE BANDIT KING (the user: "transform this beginning region into a sakura tree maze that then switches
// back to the bandit arena"; "start farther back such that the bandit arena is not fully in view coming up on it"; "cut into the
// valley side some to make it less likely that the player will easily shortcut by taking the river. We need some way of encouraging
// taking the path"). One trail from the glade to the toll bridge: past the blue heavy, out into a pocket cut from the valley's
// side, round the top of a loop and back between two ridges to the bridge head, where the berserker keeps a shut gate.
//
// This file is the planting, the camps, the shrines, the lanterns and the two stone gates. The GROUND (the cut, the ridges, the
// filled gully) is the falls hillside coder's `sakuraGround.ts`; the two are one feature and are switched on together.
import type { BarredGate, Growth, Level } from '../../core/contract';
import { addAfterLate } from '../ascent/afterLate';
import { sakuraCrestStones } from '../sakuraGround';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { trunkBaseRadius } from '../trunks';
import { Parts } from './kit';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type P2 = readonly [number, number];
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** the maze on or off, with its ground (one feature: off, the journey is as before it) */
export const SAKURA_MAZE_ON = { on: false };

export const SAKURA_MAZE = {
  /** where the old road is left: the glade's far edge */
  from: -251,
  /** the trail, glade to bridge, as drawn (walked line: `sakuraTrail()`) */
  trail: [[58.4, -251], [55.5, -244.5], [50.5, -240], [50.5, -234], [56, -231.8], [60.5, -228.5], [63.8, -223], [62.6, -216.5], [62.4, -210], [61.2, -204], [64.5, -197.5], [65, -192], [58, -189], [49.5, -187], [45.5, -181.5], [47.5, -175.5], [55, -175.4], [64, -176], [73.5, -172], [83, -167], [92, -163], [97, -156.5], [94.5, -150], [87.5, -150], [81, -152], [80, -145], [85, -138.5], [84.5, -131.5], [78.5, -125], [72.8, -116], [69.5, -107.5], [67.5, -99.5], [61.5, -93], [54.5, -90.8], [48.8, -94.5], [47.6, -103.5], [48.6, -113], [46.3, -120], [45.2, -126.5], [49.5, -131.3], [55.3, -134.3], [57.6, -139], [56.3, -143.5], [51.5, -146.6], [45.5, -147.6], [39, -147.2], [31, -145]] as P2[],
  width: 3.6,
  sides: { quiet: [[50.5, -240], [47.5, -243.5], [44.8, -246]] as P2[], rocks: [[55.5, -146.5], [58, -148.8], [60, -150.3]] as P2[] },
  sideWidth: 2.2,
  /** open rounds in the wood: centre x, z, radius */
  clearings: {
    quiet: [44.2, -246.3, 3.2], rocks: [60, -150.5, 2.6], yard: [45.8, -175, 4.6], camp1: [90.5, -143.2, 5.8], camp2: [57.5, -102.5, 4.8], court: [44, -144.5, 8.5], half: [77, -173, 3.6], fort: [56, -130.5, 3.6],
  } as Record<string, readonly [number, number, number]>,
  /** fixed enemy ids and groups: one group a camp, so nothing already built renumbers */
  camps: {
    camp1: { group: 340, ids: [2500, 2501, 2502], fire: [90.8, -143] as P2, tent: [94.2, -140.6] as P2, men: [{ at: [92.3, -142], face: [90.8, -143], rest: 'sit' as const }, { at: [89.4, -144.4], face: [90.8, -143], rest: 'sit' as const }, { at: [88.2, -141.2], face: [80, -146] }] },
    camp2: { group: 341, ids: [2503, 2504, 2505], fire: [55.8, -102.6] as P2, tent: null, men: [{ at: [57.8, -101], face: [55.8, -102.6], rest: 'sit' as const }, { at: [58.3, -102.8], face: [55.8, -102.6], rest: 'sit' as const }, { at: [57.6, -104.5], face: [55.8, -102.6], rest: 'sit' as const }] },
    /** THE KEEPER OF THE TOLL BRIDGE: he must fall before its gate lifts (the Mechanics Lead's ruling). A bandit stands in for
     *  him until his class is on main. */
    keeper: { group: 342, ids: [2506], fire: [44.5, -139.6] as P2, tent: null, men: [{ at: [37.5, -145], face: [50, -145] }] },
  },
  /** the trunks that bait his rush (with his coder) */
  bait: [[48.8, -140.2], [49, -149.6], [40.8, -149.9], [39.4, -139.4]] as P2[],
  court: { x0: 36, z0: -150.5, x1: 50.5, z1: -138.5 },
  /** a fall of cliff from the ridge's foot, uneven and touching: it hides the Fort shrine from his post (a solid, not a tree) and keeps the last
   *  bend from being cut straight into his court. None rises over `screenTop`: the ridges' crests stand 9.5 m over any foothold.
   *  x, z, radius, height */
  screen: [[38.3, -133.8, 1.9, 4.9], [41.2, -133.0, 1.36, 4.9], [43.0, -135.3, 1.66, 4.9], [45.3, -134.3, 2.12, 4.9], [47.5, -136.5, 1.86, 4.9], [49.8, -136.2, 2.05, 4.9], [50.6, -135.4, 0.69, 4.9]] as (readonly [number, number, number, number])[],
  screenTop: 10.3,
  shrines: { half: [77, -173] as P2, fort: [56, -130.5] as P2 },
  /** the stream's gate (a fixed grate) and the toll bridge's (barred until the keeper falls). `wall`: the masonry's ends along its
   *  length and its top (the gates' artist); rock stands over it to `cliff`, a crag nobody can stand on from there to `crag` and up, and
   *  beside it out to `into`, inside the ground's own rock (its faces end up to 2 m short of the masonry: no slit may be left) */
  water: { z0: -171, z1: -168, y0: 1.5, wall: [25.75, 33.75] as P2, top: 8.25, open: [27, 32.5] as P2, arch: 6.4, cliff: 20.4, crag: 24.3, into: [21.8, 36] as P2 },
  toll: { x0: 30.5, x1: 33.5, y0: 3, wall: [-149.5, -140.5] as P2, top: 12.4, open: [-146.8, -143.2] as P2, arch: 10.5, cliff: 20.4, crag: 24.4, into: [-152.2, -137.8] as P2 },
  group: 901,
  /** the lanterns, on the outside of the bends */
  lanterns: [[58.2, -244.1], [52.1, -230.9], [66.1, -222.2], [66.6, -198.8], [51.3, -190.0], [51.7, -173.3], [76.9, -173.3], [93.6, -164.7], [85.2, -152.0], [87.5, -136.1], [70.4, -116.9], [64.3, -92.2], [47.3, -93.3], [44.2, -117.8], [56.5, -132.4], [52.4, -149.5]] as P2[],
  /** blossom on every side of the trail; bamboo only at the outer edge (the Captain, from the pictures the user liked) */
  cherry: { near: 0.35, far: 10.5, space: [2.8, 3.2] as P2, slope: 46, clear: 1.9, scale: [0.78, 1.35] as P2, inside: 2.5, bend: 26, crest: 3.5, face: 1.5 },
  /** the way into the pocket, past the blue heavy: the maze at its most inviting. Larger cherries on both sides whose crowns meet over
   *  the path; `sight` stays free of trunks, so the blossom at the far end shows through the cleft. x, z, scale */
  entrance: [[55.5, -171.2, 1.55], [61.5, -170.6, 1.65], [57.5, -179.8, 1.6], [63.4, -178.9, 1.65], [69.5, -178.8, 1.5]] as (readonly [number, number, number])[],
  sight: { from: [48.6, -180.4] as P2, to: [80, -165] as P2, half: 1.6 },
  /** THE GROWTH (contract: `Level.growths`): off the trail it is thick and slow, so the path is the way. Its outline runs inside the
   *  ridges and the hill's face, so no clear strip is left along their feet, and keeps off the stream, but for the ford. Clear
   *  ground: 6 m round every fight, the shrines, the round rocks, the ford's three. */
  growth: {
    trailHalf: 1.9,
    bounds: [[40, -249.5], [66, -249.5], [66, -224], [69, -212], [72, -200], [78, -188], [88, -178], [114, -170], [114, -147], [104, -141], [92, -127], [80, -110], [78, -84], [66, -78], [54, -76], [38, -88], [34, -102], [30, -126], [30, -139], [36, -139], [50.5, -138.5], [50.5, -150.5], [36, -151.5], [31, -152], [33, -162], [38, -167], [38, -180], [44, -190], [55, -202], [52, -212], [44, -222]] as P2[],
    clear: [[45.8, -175, 6.5], [90.5, -143.2, 6], [57.5, -102.5, 6], [77, -173, 3.6], [56, -130.5, 3.6], [44.2, -246.3, 3.2], [60, -150.5, 2.6], [56.6, -225, 6.5], [62, -230, 3.2], [44, -144.5, 8.5]] as (readonly [number, number, number])[],
  },
  /** ground kept open whatever the wood does: the heavy's yard, both stone gates, the round rocks, the glade's shrine, the ford's three
   *  (their fight stays as it was). x, z, radius */
  open: [[45.1, -173.7, 5], [29.5, -169.5, 11], [31, -145, 6], [62.4, -210, 5], [60, -156, 4], [62, -230, 2.6], [56.6, -225, 6.5]] as (readonly [number, number, number])[],
  cane: { near: 10.5, far: 20, space: 2.1 },
  under: { near: 0.55, far: 11.5, step: 1.45 },
  /** the chase camera hangs this far behind a player on the trail: no trunk within `clear` of its way */
  camera: { back: 5.6, clear: 2, ahead: 12, across: 1.5 },
  /** where he is sure to stop and fight, a trunk close behind him would hide him from the camera (its column is only 1.8 m high, so
   *  the camera's pull-in does not see the tree over it): none stands within `back` metres behind the place he comes in by (`entries`), in a strip
   *  `half` wide each way that opens by `open` a metre. The keeper's four bait trunks stand all the same. */
  behind: { fights: ['yard', 'camp1', 'camp2', 'court'], back: 8, half: 3.2, open: 0.3, turn: 0.5 },
} as const;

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

/** the stones on the ridges' crests, worked out once a ground (it takes a quarter of a second): the planting keeps clear of them, the last step lays them */
const CRESTS = new WeakMap<Level['terrain'], Box3[]>();
const crestStones = (t: Level['terrain']): Box3[] => {
  const was = CRESTS.get(t);
  if (was) return was;
  const now = sakuraCrestStones(t);
  CRESTS.set(t, now);
  return now;
};

export function journeySakuraMaze(ctx: JourneyCtx): LegStructures {
  const S = SAKURA_MAZE;
  const P = new Parts(ctx.terrain, 1, S.group);
  const h = (x: number, z: number) => P.hf.height(x, z);
  const at = ([x, z]: P2): Vec3 => ({ x, y: h(x, z), z });
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([a, b]) => !!phys.waterAt(x + a, z + b));
  const trail = sakuraTrail();
  const sides = Object.values(S.sides);
  const rounds = Object.values(S.clearings);
  /** metres from the edge of the nearest trail, side trail or clearing (negative: on it) */
  const edge = (x: number, z: number) => Math.min(lineD(trail, x, z) - S.width / 2, ...sides.map((l) => lineD(l, x, z) - S.sideWidth / 2), ...rounds.map(([a, b, r]) => Math.hypot(a - x, b - z) - r));
  const rng = new Rng(ctx.seed * 7753 + 29);

  /** the bamboo gives way to blossom over the first metres past the glade */
  const givesWay = (z: number) => rng.next() < Math.min(1, (z - S.from + 6) / 30);

  // --- the trail and its side trails, drawn
  P.out.paths.push({ id: 'sakura-maze', width: S.width, surface: 'earth', main: true, points: trail.map(at) });
  for (const [id, line] of Object.entries(S.sides)) P.out.paths.push({ id: `sakura-${id}`, width: S.sideWidth, surface: 'earth', points: smoothWay(line).map(at) });

  // --- cleared: whatever stood on the trail and in the clearings, and the bamboo that gives way beside them
  const seen = new Set<string>();
  const clear = (x: number, z: number, half: number, rocks = false) => {
    const key = `${Math.round(x / 2)},${Math.round(z / 2)},${half},${rocks}`;
    if (!seen.has(key)) seen.add(key), P.clear(x - half, z - half, x + half, z + half, { trees: true, undergrowth: true, zones: true, ...(rocks ? { rocks: true, outcrops: true } : {}) });
  };
  for (const [x, z] of [...trail, ...sides.flat()]) clear(x, z, 3.2);
  for (const [x, z, r] of rounds) clear(x, z, r);
  // (the valley's scattered boulders too, where they stand on the trail, a shrine or a fight: they differ from seed to seed. The two
  // round rocks by the bridge, which the user knows, are off all of these and stay)
  for (const [x, z] of trail) clear(x, z, 2.6, true);
  for (const { tag, shape, box: b } of ctx.ground.solids) {
    if (tag !== 'rock' || shape !== 'cylinder' || b.max.x < 0 || b.min.x > 130 || b.max.z < S.from || b.min.z > -60) continue;
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; // (a big one by its edge: it leans in from farther off)
    if (lineD(trail, x, z) - (b.max.x - b.min.x) / 2 < 2.4) P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: false, rocks: true });
  }
  for (const name of ['camp1', 'camp2', 'court', 'half', 'fort'] as const) { const [x, z, r] = S.clearings[name]; clear(x, z, r, true); }

  for (const d of ctx.ground.decor) {
    if (d.kind !== 'bamboo' || d.pos.x < 0 || d.pos.x > 130 || d.pos.z < S.from || d.pos.z > -60) continue;
    if (edge(d.pos.x, d.pos.z) < S.cane.near && givesWay(d.pos.z)) P.clear(d.pos.x - 0.01, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.z + 0.01, { trees: true, undergrowth: true, zones: false });
  }

  // (the stream's own reeds keep to its shoulders for the last 12 m, so the grate is plain to see from the water)
  for (const d of ctx.ground.decor)
    if (d.kind === 'reeds' && d.pos.z < S.water.z1 + 1 && d.pos.z > S.water.z0 - 12.5 && d.pos.x > S.water.wall[0] && d.pos.x < S.water.wall[1]) P.clear(d.pos.x - 0.01, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.z + 0.01, { trees: false, undergrowth: true, zones: false });

  // --- solids that were there and stay, and the ones this file stands
  const goes = (b: Box3) => P.out.clear.some((c) => { const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2; return x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z; });
  const standing = ctx.ground.solids.filter((s) => !(s.tag === 'trunk' && goes(s.box)) && s.box.max.x > 0 && s.box.min.x < 130 && s.box.max.z > -262 && s.box.min.z < -60).map((s) => s.box);
  const clearOf = (x: number, z: number, m: number) => standing.every((b) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) > m);
  const wall = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, tag: string) => {
    const s = P.solid(box3(x0, y0, z0, x1, y1, z1), tag === 'sakura-water-grate' ? 'wood' : tag === 'sakura-gate-rock' ? 'rock' : 'stone', { tag, group: S.group });
    s.climbable = false;
    standing.push(s.box);
  };
  // (the crag on the rock over a gate. The King's battlements stand at 15.8 and his towers at 16, and once the toll gate is open he can jump
  // from them: from that rock the ridges lead past the seal. So its top is 8.2 m and more over them, and nobody can stand on it: two rows of
  // slide-off stones, 1.5 m thick, that cover the rock whole; no two that touch are level)
  const crag = (along: P2, box: (a: number, b: number, row: number, y: number) => Box3, low: number) => {
    const n = Math.round((along[1] - along[0]) / 2.4), step = (along[1] - along[0]) / n;
    for (const row of [0, 1]) for (let i = 0; i < n; i++) {
      const s = P.solid(box(mm(along[0] + i * step), mm(along[0] + (i + 1) * step), row, mm(low + [0, 0.7, 0.25, 1, 0.55, 0.2][i % 6] + row * 1.3)), 'rock', { tag: 'ledge-cap', group: S.group });
      Object.assign(s, { climbable: false, slideTop: true });
      standing.push(s.box);
    }
  };
  {
    const w = S.water, m = (w.z0 + w.z1) / 2;
    wall(w.wall[0], w.open[0], w.z0, w.z1, w.y0, w.top, 'sakura-water-wall');
    wall(w.open[1], w.wall[1], w.z0, w.z1, w.y0, w.top, 'sakura-water-wall');
    wall(w.open[0], w.open[1], w.z0, w.z1, w.arch, w.top, 'sakura-water-wall');
    wall(w.open[0], w.open[1], m - 0.2, m + 0.2, w.y0, w.arch, 'sakura-water-grate');
    wall(w.wall[0], w.wall[1], w.z0, w.z1, w.top, w.cliff, 'sakura-gate-rock');
    wall(w.into[0], w.wall[0], w.z0, w.z1, w.y0, w.cliff, 'sakura-gate-rock');
    wall(w.wall[1], w.into[1], w.z0, w.z1, w.y0, w.cliff, 'sakura-gate-rock');
    crag(w.into, (a, b, k, y) => box3(a, w.cliff, k ? m : w.z0, b, y, k ? w.z1 : m), w.crag);
    const t = S.toll;
    wall(t.x0, t.x1, t.wall[0], t.open[0], t.y0, t.top, 'sakura-toll-wall');
    wall(t.x0, t.x1, t.open[1], t.wall[1], t.y0, t.top, 'sakura-toll-wall');
    wall(t.x0, t.x1, t.open[0], t.open[1], t.arch, t.top, 'sakura-toll-wall');
    wall(t.x0, t.x1, t.wall[0], t.wall[1], t.top, t.cliff, 'sakura-gate-rock');
    wall(t.x0, t.x1, t.into[0], t.wall[0], t.y0, t.cliff, 'sakura-gate-rock');
    wall(t.x0, t.x1, t.wall[1], t.into[1], t.y0, t.cliff, 'sakura-gate-rock');
    const mid = (t.x0 + t.x1) / 2;
    crag(t.into, (a, b, k, y) => box3(k ? mid : t.x0, t.cliff, a, k ? t.x1 : mid, y, b), t.crag);
  }
  for (const [x, z, r, up] of S.screen) {
    const s = P.solid(box3(x - r, h(x, z) - 0.6, z - r, x + r, Math.min(h(x, z) + up, S.screenTop), z + r), 'rock', { tag: 'rock', shape: 'cylinder', group: S.group }); // (the group: World Art draws these seven as one fall)
    s.climbable = false;
    standing.push(s.box);
  }
  // (its rubble: small stones at the feet, drawn only, so none is a step)
  for (const [x, z, r] of S.screen)
    for (let k = 0; k < 5; k++) {
      const a = rng.range(0, Math.PI * 2), d = r + rng.range(0.15, 0.9), [u, v] = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      if (edge(u, v) > 0.2) P.decor('rock', u, v, { scale: rng.range(0.35, 0.8), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'rubble' });
    }

  // --- the cherries: packed along both sides, round solid trunks nobody can stand on
  const crests = crestStones(ctx.terrain);
  /** (a trunk beside a ridge is something to kick off: none within 3 m plus its radius of a crest) */
  const byCrest = (x: number, z: number) => crests.some((b) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) < S.cherry.crest);
  /** (between a trunk and a rock face he slides down, he would jam: none within a metre and its radius of ground too steep to stand on) */
  const byFace = (x: number, z: number) => [0.75, 1.15, S.cherry.face].some((m) => Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).some((a) => slope(x + Math.cos(a) * m, z + Math.sin(a) * m) > 52));
  const cherries: P2[] = [];
  const cherry = (px: number, pz: number, scale: number) => {
    const [x, z] = [mm(px), mm(pz)];
    const seed = rng.int(1, 1 << 30);
    const r = mm(trunkBaseRadius('blossom', scale, seed) as number);
    const y = h(x, z);
    cherries.push([x, z]);
    P.decor('blossom', x, z, { y, scale, seed, yaw: rng.range(0, Math.PI * 2), tag: 'sakura-maze' });
    const s = P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' });
    Object.assign(s, { climbable: false, slideTop: true }); // (its top is inside the drawn tree: never a place to stand or a hold)
    standing.push(s.box);
  };
  for (const [x, z] of S.bait) cherry(x, z, 1.05);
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
  /** (the ridges and the bank carry no tree: nothing there to climb by; their ground is over y 7 and steep) */
  const plantable = (x: number, z: number) => z > S.from + 1 && z < -68 && x > (z > -150 ? 27 : z > -170 ? 19.5 : 12) && x < 116 && !byCrest(x, z) && S.open.every(([a, b, r]) => Math.hypot(a - x, b - z) > r) && !(h(x, z) > 7.6 && z > -200) && slope(x, z) < S.cherry.slope;
  // (the set trees at the way in: none where the broken rock steps out to it)
  for (const [x, z, scale] of S.entrance) if (plantable(x, z) && !byFace(x, z)) cherry(x, z, scale);
  const points = (step: number): P2[] => {
    const out: [number, number, number][] = [];
    for (let z = S.from; z < -68; z += step) for (let x = 12; x < 116; x += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next()]);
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
  for (const [x, z] of points(0.9)) {
    const e = edge(x, z);
    if (e < S.cherry.near || e > S.cherry.far || !givesWay(z) || !plantable(x, z) || wet(x, z, 1.1) || inView(x, z) || crowdsBend(x, z) || behindFight(x, z) || segD(x, z, S.sight.from, S.sight.to) < S.sight.half || !clearOf(x, z, S.cherry.clear) || byFace(x, z)) continue;
    const space = S.cherry.space[e < 4 ? 0 : 1];
    if (cherries.some(([a, b]) => Math.hypot(a - x, b - z) < space)) continue;
    cherry(x, z, e < 1.6 ? rng.range(S.cherry.scale[0], 1) : rng.range(0.9, S.cherry.scale[1]));
  }
  // --- the outer edge: bamboo, drawn only
  const canes: P2[] = ctx.ground.decor.filter((d) => d.kind === 'bamboo' && d.pos.x > 0 && d.pos.x < 130 && d.pos.z > -262 && d.pos.z < -60).map((d) => [d.pos.x, d.pos.z] as const);
  for (const [x, z] of points(1)) {
    const e = edge(x, z);
    if (z < -200 || e < S.cane.near || e > S.cane.far || !plantable(x, z) || wet(x, z, 0.6) || !clearOf(x, z, 0.5) || canes.some(([a, b]) => Math.hypot(a - x, b - z) < S.cane.space)) continue;
    canes.push([x, z]);
    P.decor('bamboo', x, z, { scale: rng.range(0.85, 1.3), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'cane' });
  }
  // --- the undergrowth: dark and thick beside the path
  for (const [x, z] of points(S.under.step)) {
    const e = edge(x, z);
    if (e < S.under.near || e > S.under.far || !givesWay(z) || !plantable(x, z) || wet(x, z, 0.4) || !clearOf(x, z, 0.4)) continue;
    const shrub = rng.chance(0.55);
    P.decor('grass', x, z, { scale: shrub ? rng.range(1.5, 2.5) : rng.range(0.9, 1.4), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: shrub ? 'shrub' : 'fern' });
  }
  // --- the edge stones and the lanterns that lead round the bends
  for (let i = 2; i < trail.length - 2; i += 2)
    for (const s of [-1, 1]) {
      const a = trail[i - 1], b = trail[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const x = trail[i][0] + (s * (b[1] - a[1]) * 1.95) / l + rng.range(-0.15, 0.15), z = trail[i][1] - (s * (b[0] - a[0]) * 1.95) / l + rng.range(-0.15, 0.15);
      if (rng.next() < 0.8 && !wet(x, z, 0.2) && edge(x, z) > -0.1) P.decor('rock', x, z, { scale: rng.range(0.3, 0.5), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'path-edge' });
    }
  for (const [x, z] of S.lanterns) P.decor('stoneLantern', x, z, {});

  // --- the camps
  for (const [key, c] of Object.entries(S.camps)) {
    P.decor('campfire', c.fire[0], c.fire[1], { scale: 0.8 });
    if (c.tent) P.decor('house', c.tent[0], c.tent[1], { scale: 0.6, yaw: 0.5, tag: 'bandit-tent' });
    P.out.squads.push({
      key: `SM-${key}`,
      members: c.men.map((m, i) => ({ id: c.ids[i], kind: 'ninja' as const, class: 'bandit' as const, pos: at(m.at as P2), yaw: Math.atan2(m.face[0] - m.at[0], m.face[1] - m.at[1]), ...('rest' in m ? { rest: m.rest } : {}) })),
    });
    P.out.checks.fights.push({ key: `SM-${key}`, x: c.fire[0], z: c.fire[1], ...(key === 'camp2' ? { stealth: true } : {}) });
  }

  P.out.checks.road = trail.map(at);
  P.out.checks.roadWidth = S.width;
  return P.out;
}

/** What only the assembly can do, once every piece is on (one call at the end of `buildJourney`): the old road ends at the glade
 *  and picks up again on the bridge; the Fort shrine and its lantern move back up the trail, out of the keeper's clearing, and the
 *  bare checkpoint under the new ridge becomes the half-way shrine; the toll bridge's gate is barred; the growth is laid. */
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
  fort.pos = at(S.shrines.fort); fort.yaw = facing(S.shrines.fort);
  bare.pos = at(S.shrines.half); bare.yaw = facing(S.shrines.half); bare.shrine = true; bare.name = 'Half-way shrine';
  if (lantern) lantern.pos = at([S.shrines.fort[0] + 1.8, S.shrines.fort[1] + 1.4]);
  const t = S.toll, c = S.court, mid = (t.x0 + t.x1) / 2, floor = phys.terrainHeight((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2);
  const gate: BarredGate = { id: 1 + Math.max(0, ...(level.barredGates ?? []).map((g) => g.id)), bar: [box3(mid - 0.2, t.y0, t.open[0], mid + 0.2, t.arch, t.open[1])], court: box3(c.x0, floor - 0.5, c.z0, c.x1, floor + 3, c.z1), groups: [S.camps.keeper.group] };
  level.barredGates = [...(level.barredGates ?? []), gate];
  const growth: Growth = {
    id: 1 + Math.max(0, ...(level.growths ?? []).map((q) => q.id)),
    bounds: S.growth.bounds.map(([x, z]) => ({ x, z })),
    trails: ['sakura-maze', ...Object.keys(S.sides).map((id) => `sakura-${id}`)],
    trailHalf: S.growth.trailHalf,
    clearings: S.growth.clear.map(([x, z, radius]) => ({ pos: at([x, z]), radius })),
  };
  level.growths = [...(level.growths ?? []), growth];
  // the stones on the ridges' crests (sakuraGround.ts): nobody can stand there, so from the King's fort no ridge leads past his seal. They
  // come after everything, with fresh ids (afterLate.ts); none where the maze's own ground is off
  addAfterLate(level, 'the sakura maze', crestStones(level.terrain).map((box) => ({ box, material: 'rock' as const, tag: 'ledge-cap', group: S.group, climbable: false, slideTop: true })));
}
