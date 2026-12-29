// THE FAR BANK (leg 3's late structure; the user, 2026-12-22: "this side of the river needs to be so thick with trees that its hard
// to move through, and have a few enemies to punish players from just crossing the river to avoid fights"; then "Yes, and slow
// the outer part of the gates' own wood too" and "we should still have a few more enemies along thousand gates").
//
// EVERY WAY ROUND THE GATES' ROAD IS DENSE GROWTH (`Zone.dense`: he runs at 4.7 m/s in it, never sprints): the far bank, four reed
// beds across the river, the near shore, the hillside behind the gates and the outer part of the gates' own wood (≥ 12 m from the
// road; its look unchanged: zones only). A winding trail, at normal speed, leads through the far bank past its posts.
// The posts and their numbers are the Mechanics Lead's (five on the far bank, the ronin's place kept; three at the gates' entry).
import type { Level } from '../../core/contract';
import { box3, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { GATES_FORK_ON } from './gatesFork';
import { AUTUMN_BANK_BEFORE } from '../autumnBank';
import { Parts } from './kit';
import { feet } from './leg2';
import { smoothWay } from './smoothWay';
import type { JourneyCtx, LegStructures } from './types';

type XZ = [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const FAR_BANK_ON = { on: true };

export const FAR_BANK = {
  group: 234,
  ninja: 2108,
  /** the wood on the far bank: from the river to the foot of the valley's wall */
  far: { z0: 264, z1: 427, xMax: 126, bank: 4.6 },
  /** nothing below this height: the bank's south end is a cliff (41.5 → 30 m), and its foot is the Empress's side of her line */
  floor: 38.5,
  /** the ronin's ground (his straight runs along z on the trail), the pair's clearing (centre, radius) */
  duel: { x0: 84, z0: 333, x1: 96, z1: 351 },
  pair: { x: 97, z: 385, r: 4.2 },
  /** no trunk and no tall plant here: the camera stands 6.5 m behind him as he comes into the ronin's ground */
  lens: { x0: 82, z0: 320.5, x1: 98, z1: 333 },
  /** the growth on the road's own side of the river, and on the hillside behind the gates */
  near: [
    [[52, 290], [57, 290], [62, 304], [64, 320], [63, 345], [61, 345], [60, 336], [57, 318]],
    [[58, 354], [63, 354], [66, 368], [72, 384], [73, 396], [66, 396], [63, 384], [63, 372], [56, 364]],
    // (the hillside's wood grown on to the back walls of the waystation's houses: the open strip there was a free way past the crossing)
    [[19, 348], [24, 348], [29, 358], [33, 362.5], [33, 366], [29.2, 366.6], [29.2, 373], [32.5, 374], [32.5, 384], [34, 385], [34, 390.5], [29, 394], [19, 394]],
  ] as XZ[][],
  hill: [[[4, 338], [20, 352], [20, 396], [12, 396], [6, 389], [-40, 389], [-40, 290], [-12, 290], [-12, 338]]] as XZ[][],
  /** the reed beds: 14 m of the river each, clear of all three lines of stepping stones (z 296: the fork's, gatesFork.ts; 315; 346) */
  reeds: { z: [304.5, 331, 369, 388], half: 7, cell: 1.1, /** without the fork: its stones aren't there */ alone: [300, 331, 369, 388] },
  /** the trail as drawn by hand; `smoothWay` rounds it (the ronin's straight pinned). Its blind ends leave the main line */
  trail: {
    width: 3.2,
    main: [[67, 283], [80, 286], [96, 284], [109, 292], [108, 303], [96, 311], [86, 312], [81, 318], [83, 326], [90, 335], [90, 342], [90, 349], [95, 357], [104, 357], [109, 364], [106, 371], [97, 371], [86, 368], [85, 380], [97, 383], [112, 386], [113, 398], [103, 411], [106, 416], [95, 419], [86, 415]] as XZ[],
    ends: [[[109, 292], [113, 296], [117, 303]], [[109, 364], [113, 366], [118, 373]], [[97, 384], [93, 389], [93, 396]]] as XZ[][],
    straight: { x: 90, z0: 336, z1: 348 },
  },
  /** trees: closest two trunks (centre to centre, and never under `gap` + 5 cm bark to bark), bark to any other solid, off the trail's line, off the water; the steepest ground; bark to a
   *  containment line (at 2 m one trunk's slide-off top shed 4 of 24 dropped players over the south cliff) */
  tree: { space: 2.4, gap: 1.6, trail: 2.2, water: 1.6, slope: 45, rim: 3, maple: [1.25, 1.65] as XZ, pine: [1.1, 1.5] as XZ },
  /** tall scrub where a tree is refused: off the trail and the water (the river stays in sight), its size */
  scrub: { trail: 5, water: 6, scale: [0.9, 1.3] as XZ, /** the same on the hillside by the gates' road, where he walks through it: hip-high (gatesBrush.ts) */ hill: 0.4 },
  /** undergrowth: a piece per cell this wide (the hillside, seen from afar only, is thinner); within `low` m of
   *  the trail's line only ferns, so the way ahead reads, and the same round each `open` spot (x, z, m: where the user looked
   *  up the river; the camera stands 6.5 m behind him) */
  under: { cell: 1.5, hillCell: 2.6, /** the hillside's low maples, this much smaller */ hill: 0.6, trail: 1.6, low: 4.6, open: [[70, 271, 6]] as [number, number, number][] },
  /** a dense box's top over the highest ground under it (the Mechanics Lead's rule: at least 8 m), and over any rock a player could
   *  jump from inside it (his feet reach 3.83 m) */
  top: { ground: 8, rock: 4.4 },
} as const;

/** THE DENSE BOXES [x0, z0, x1, z1]: overlapping on purpose. The growth's depth is measured inside EACH box and the deepest counts
 *  (contract, `Zone.dense`), so boxes laid edge to edge would slow nobody at their seams. Chosen greedily over a 1 m grid of the
 *  growth (its outline above, less the trail, the fork's two paths, the clearings, the houses, the fight grounds and
 *  12 m round the gates' road);
 *  farBank.test.ts holds what they must give. */
export const FAR_BANK_DENSE: readonly (readonly [number, number, number, number])[] = [
  [59, 264, 119, 280], [60, 264, 120, 281], [60, 264, 66, 282], [68, 264, 126, 282], [72, 264, 126, 283], [76, 264, 87, 284], [98, 264, 126, 284],
  [101, 264, 126, 286], [103, 264, 126, 287], [107, 264, 126, 290], [109, 264, 126, 292], [113, 264, 126, 295], [116, 264, 126, 299], [117, 264, 126, 301],
  [58, 268, 118, 278], [56, 269, 116, 274], [57, 269, 117, 276], [119, 282, 126, 342], [35, 283, 45, 288], [36, 284, 51, 291], [39, 284, 51, 292],
  [66, 285, 71, 291], [89, 286, 97, 309], [43, 287, 54, 293], [82, 287, 98, 308], [-44, 288, 5, 337], [81, 288, 100, 307], [-44, 289, 6, 336], [80, 289, 102, 305],
  [-44, 290, 8, 334], [52, 290, 57, 294], [79, 290, 104, 304], [78, 292, 106, 302], [77, 293, 107, 300], [76, 294, 80, 321], [76, 294, 81, 317], [75, 295, 83, 314],
  [73, 296, 87, 311], [39, 297, 50, 322], [40, 298, 61, 327], [42, 298, 102, 302], [50, 298, 61, 346], [51, 298, 58, 347], [63, 298, 103, 305], [64, 298, 94, 310],
  [64, 298, 87, 311], [110, 300, 114, 360], [-44, 301, 10, 332], [-44, 302, 11, 331], [-44, 302, 12, 328], [109, 302, 115, 362], [-44, 303, 13, 326],
  [49, 303, 62, 345], [-44, 304, 14, 323], [108, 304, 116, 361], [109, 305, 126, 363], [110, 305, 126, 364], [106, 306, 126, 358], [114, 306, 126, 366],
  [104, 307, 126, 356], [41, 308, 63, 330], [43, 308, 63, 334], [101, 309, 126, 356], [117, 310, 126, 370], [98, 311, 126, 355], [96, 312, 126, 355],
  [88, 313, 126, 330], [90, 313, 126, 333], [86, 314, 126, 328], [85, 315, 126, 327], [45, 316, 64, 338], [46, 316, 64, 340], [48, 316, 64, 343],
  [84, 316, 126, 325], [-44, 317, 4, 377], [66, 324, 81, 338], [65, 326, 82, 338], [75, 328, 83, 342], [75, 329, 84, 341], [45, 334, 84, 338], [-44, 339, 6, 389],
  [-44, 341, 8, 389], [-44, 343, 10, 389], [-44, 345, 13, 389], [120, 346, 126, 406], [75, 347, 84, 376], [-44, 348, 16, 389], [73, 348, 84, 357],
  [12, 351, 19, 396], [74, 351, 90, 361], [75, 351, 89, 376], [81, 351, 88, 379], [82, 351, 88, 395], [-40, 352, 20, 389], [8, 352, 20, 392], [11, 352, 20, 395],
  [75, 353, 91, 372], [58, 354, 63, 364], [75, 354, 92, 371], [57, 356, 64.8, 364], [75, 357, 95, 370], [75, 358, 98, 369], [75, 359, 103, 369], [75, 361, 105, 368],
  [64.8, 362, 104, 369], [62, 362, 92, 364], [64.8, 362, 106, 367], [64.8, 362, 67, 386], [68, 362, 89, 374], [69, 362, 89, 376],
  [64.8, 372, 68, 386],
  [64.8, 377, 70, 386], [82, 378, 89, 395], [64.8, 380, 71, 390], [73, 381, 90, 395], [84, 382, 91, 399],
  [85, 382, 91, 409], [65, 383, 72, 394], [66, 387, 91, 395], [66, 387, 74, 396],
  [109, 410, 126, 427],
  [108, 413, 126, 427], [106, 416, 126, 427], [103, 418, 126, 427], [88, 419, 92, 424], [99, 419, 126, 427], [89, 420, 126, 427],
  // (round the north climb's wide bend: at least 1.6 m clear of the trail's line there)
  [82, 360, 92, 388], [68, 362, 94, 374], [108, 369, 114, 383], [101, 372, 116, 382], [98, 373, 116, 380],
  [109, 375, 126, 384], [112, 375, 126, 386], [115, 375, 126, 427], [100, 387, 107, 403], [96, 389, 109, 400], [95, 390, 106, 404], [95, 390, 110, 399], [93, 398, 104, 407],
  [93, 398, 102, 413], [93, 398, 101, 415], [112, 402, 126, 427], [110, 405, 126, 427], [106, 411, 126, 427],
  // (behind the waystation: up to the village's fence, x 23.5 and z 364, as on its east side, x 64.8: the ground inside was cleared for the
  // village (waystationVillage.ts), and slow ground with nothing on it is a fault: the user, 28 December)
  [9, 348, 23.5, 395], [9, 348, 24.5, 364], [9, 350, 25, 364], [9, 354, 27, 364], [9, 358, 29.5, 364],
];
/** The same growth where the fork is switched off (`GATES_FORK_ON`): as it was before its two paths were cut into it */
const FAR_BANK_DENSE_ALONE: typeof FAR_BANK_DENSE = [
  [59, 264, 119, 280], [60, 264, 120, 281], [60, 264, 66, 282], [68, 264, 126, 282], [72, 264, 126, 283], [76, 264, 87, 284], [98, 264, 126, 284], [101, 264, 126, 286],
  [103, 264, 126, 287], [107, 264, 126, 290], [109, 264, 126, 292], [113, 264, 126, 295], [116, 264, 126, 299], [117, 264, 126, 301], [58, 268, 118, 278], [56, 269, 116, 274],
  [57, 269, 117, 276], [119, 282, 126, 342], [35, 283, 45, 288], [36, 283, 45, 291], [37, 284, 51, 294], [38, 284, 51, 300], [65, 285, 71, 289], [38, 286, 53, 300],
  [66, 286, 75, 291], [89, 286, 97, 309], [68, 287, 99, 307], [75, 287, 94, 310], [75, 287, 83, 314], [75, 287, 87, 311], [76, 287, 80, 321], [76, 287, 81, 317],
  [-44, 288, 5, 337], [39, 288, 55, 322], [-44, 289, 6, 336], [68, 289, 102, 305], [-44, 290, 8, 334], [51, 290, 57, 347], [68, 290, 104, 304], [68, 291, 105, 303],
  [40, 293, 61, 327], [46, 293, 106, 302], [47, 293, 107, 300], [63, 293, 100, 307], [110, 300, 114, 360], [-44, 301, 10, 332], [-44, 302, 11, 331], [-44, 302, 12, 328],
  [109, 302, 115, 362], [-44, 303, 13, 326], [51, 303, 62, 347], [-44, 304, 14, 323], [108, 304, 116, 361], [109, 305, 126, 363], [110, 305, 126, 364], [106, 306, 126, 358],
  [114, 306, 126, 366], [104, 307, 126, 356], [41, 308, 63, 330], [43, 308, 63, 334], [101, 309, 126, 356], [117, 310, 126, 370], [98, 311, 126, 355], [96, 312, 126, 355],
  [88, 313, 126, 330], [90, 313, 126, 333], [86, 314, 126, 328], [85, 315, 126, 327], [44, 316, 64, 336], [46, 316, 64, 340], [48, 316, 64, 343], [49, 316, 64, 345],
  [51, 316, 64, 347], [84, 316, 126, 325], [-44, 317, 4, 377], [76, 323, 81, 376], [66, 324, 81, 338], [65, 326, 82, 338], [75, 329, 84, 376], [45, 334, 84, 338],
  [-44, 339, 6, 389], [74, 339, 84, 361], [-44, 341, 8, 389], [-44, 343, 10, 389], [-44, 345, 13, 389], [73, 347, 84, 357], [-44, 348, 16, 389], [120, 348, 126, 408],
  [12, 351, 19, 396], [75, 351, 90, 373], [81, 351, 88, 379], [82, 351, 88, 395], [-40, 352, 20, 389], [8, 352, 20, 392], [11, 352, 20, 395], [58, 354, 63, 364],
  [75, 354, 92, 371], [57, 356, 64.8, 364], [75, 357, 95, 370], [75, 358, 98, 369], [75, 359, 103, 369], [56, 361, 65, 364], [75, 361, 105, 368], [64.8, 362, 104, 369],
  [62, 362, 92, 364], [64.8, 362, 106, 367], [64.8, 362, 67, 386], [68, 362, 89, 374], [69, 362, 89, 376],
  [64.8, 372, 68, 386], [64.8, 377, 70, 386],
  [82, 378, 89, 395], [64.8, 380, 71, 390], [73, 381, 90, 395], [84, 382, 91, 399], [85, 382, 91, 409], [65, 383, 72, 394], [66, 387, 91, 395],
  [66, 387, 74, 396],
  [109, 410, 126, 427], [108, 413, 126, 427], [106, 416, 126, 427], [103, 418, 126, 427], [88, 419, 92, 424], [99, 419, 126, 427],
  [89, 420, 126, 427],
  // (round the north climb's wide bend: at least 1.6 m clear of the trail's line there)
  [82, 360, 92, 388], [68, 362, 94, 374], [108, 369, 114, 383], [106, 371, 115, 383], [101, 372, 116, 382], [98, 373, 116, 380],
  [109, 375, 126, 384], [112, 375, 126, 386], [115, 375, 126, 427], [100, 387, 107, 403], [96, 389, 109, 400], [95, 390, 106, 404], [95, 390, 110, 399], [93, 398, 104, 407],
  [93, 398, 102, 413], [93, 398, 101, 415], [112, 402, 126, 427], [110, 405, 126, 427], [106, 411, 126, 427],
  // (behind the waystation: up to the village's fence, x 23.5 and z 364, as on its east side, x 64.8: the ground inside was cleared for the
  // village (waystationVillage.ts), and slow ground with nothing on it is a fault: the user, 28 December)
  [9, 348, 23.5, 395], [9, 348, 24.5, 364], [9, 350, 25, 364], [9, 354, 27, 364], [9, 358, 29.5, 364],
];

/** the trail's lines, smoothed: the main way, then its blind ends (each from the nearest point of the main way) */
export function farBankTrail(): XZ[][] {
  const T = FAR_BANK.trail;
  const main = smoothWay(T.main, { pin: (x, z) => Math.abs(x - T.straight.x) < 0.8 && z > T.straight.z0 && z < T.straight.z1 });
  const on = ([x, z]: XZ) => main.reduce((b, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? q : b));
  return [main, ...T.ends.map((e) => smoothWay([on(e[0]), ...e.slice(1)]))];
}
const segD = (x: number, z: number, p: readonly XZ[]) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1];
    const ex = p[i][0] - ax;
    const ez = p[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};
const inPoly = (x: number, z: number, p: readonly XZ[]) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** `others`: the late structures applied before this one (the gates' wood): its trunks keep clear of theirs */
export function journeyFarBank(ctx: JourneyCtx, others: readonly LegStructures[] = []): LegStructures {
  const F = FAR_BANK;
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const reach = (b: Box3) => b.max.x > -50 && b.min.x < 135 && b.max.z > 255 && b.min.z < 435;
  const solids = [...ctx.ground.solids, ...others.flatMap((o) => o.solids)].filter((s) => reach(s.box));
  const river = ctx.ground.rivers
    .flatMap((r) => (r.widths[0] >= 8 ? r.points.map((p): XZ => [p.x, p.y]) : []))
    .filter(([x, z]) => x > 40 && x < 100 && z > 262 && z < 445)
    .sort((a, b) => a[1] - b[1]);
  const mid = (z: number) => {
    let i = 1;
    while (i < river.length - 1 && river[i][1] < z) i++;
    const [a, b] = [river[i - 1], river[i]];
    return a[0] + (b[0] - a[0]) * Math.max(0, Math.min(1, (z - a[1]) / (b[1] - a[1] || 1)));
  };
  // ------------------------------------------------------------------------------------------------ the trail
  const trail = farBankTrail();
  trail.forEach((line, i) =>
    P.out.paths.push({ id: i ? `far-bank-end-${i}` : 'far-bank-trail', points: line.map(([x, z]) => ({ x: r3(x), y: r3(th(x, z)), z: r3(z) })), width: F.trail.width, surface: 'earth' }),
  );
  const offTrail = (x: number, z: number) => Math.min(...trail.map((l) => segD(x, z, l)));
  // ------------------------------------------------------------------------------------------------ where it grows
  const D = F.duel;
  const clearing = (x: number, z: number) => (x > D.x0 && x < D.x1 && z > D.z0 && z < D.z1) || Math.hypot(x - F.pair.x, z - F.pair.z) < F.pair.r;
  const far = (x: number, z: number) => z > F.far.z0 && z < F.far.z1 && x < F.far.xMax && x > mid(z) + F.far.bank;
  const hill = (x: number, z: number) => F.hill.some((p) => inPoly(x, z, p));
  const grows = (x: number, z: number) => (far(x, z) || hill(x, z) || F.near.some((p) => inPoly(x, z, p))) && !clearing(x, z);
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
  // (the steepest true gradient of the plant's own terrain cell, both axes: no plant depends on a neighbouring cell's ground)
  const T = ctx.terrain;
  const preBank = AUTUMN_BANK_BEFORE.get(T);
  const Hslope = preBank?.heights ?? T.heights;
  const slope = (x: number, z: number) => {
    const c = Math.max(0, Math.min(T.cols - 2, Math.floor((x - T.originX) / T.cellSize)));
    const r = Math.max(0, Math.min(T.rows - 2, Math.floor((z - T.originZ) / T.cellSize)));
    const h = (i: number, j: number) => Hslope[(r + j) * T.cols + c + i];
    const gx = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / T.cellSize;
    const gz = Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / T.cellSize;
    return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
  };
  // (no trunk on a containment line. The gates' wood also refuses one whose top is within a climb of the line's: not needed here,
  // no body stands on these tops — `slideTop` below)
  const g = ctx.info.grid;
  const at = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v)));
  const contain = (x: number, z: number) => ctx.info.containD[at((z - g.originZ) / g.cellSize, g.rows) * g.cols + at((x - g.originX) / g.cellSize, g.cols)];
  const routes = ctx.layout.paths.map((p) => ({ pts: p.points.map(([x, , z]): XZ => [x, z]), half: (p.width ?? 0) / 2 }));
  const lens = (x: number, z: number) => x > F.lens.x0 && x < F.lens.x1 && z > F.lens.z0 && z < F.lens.z1;
  const low = (x: number, z: number) => lens(x, z) || offTrail(x, z) < F.under.low || F.under.open.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
  // ------------------------------------------------------------------------------------------------ the trees
  // Spots thrown over the plan alone, in an order drawn from the seed, none within `space` of an earlier one; THEN each is kept or
  // dropped on its own ground. So a ground edit that drops one tree moves no other.
  const W = F.tree;
  const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ 0x5fa27) >>> 0 || 1);
  const throws: { x: number; z: number; k: number; seed: number; a: number; b: number }[] = [];
  for (let z = F.far.z0; z < F.far.z1; z += 0.9)
    for (let x = -40; x < F.far.xMax; x += 0.9) {
      const t = { x: r3(x + rng.range(0, 0.9)), z: r3(z + rng.range(0, 0.9)), k: rng.next(), seed: rng.int(1, 1 << 30), a: rng.next(), b: rng.next() };
      if (grows(t.x, t.z)) throws.push(t);
    }
  throws.sort((p, q) => p.k - q.k);
  const cell = new Map<number, [number, number, number][]>();
  const key = (x: number, z: number) => (Math.floor(x / 3) + 100) * 1000 + Math.floor(z / 3);
  const crowded = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((cell.get(key(x + i * 3, z + j * 3)) ?? []).some((q) => Math.hypot(q[0] - x, q[1] - z) < Math.max(W.space, q[2] + r + W.gap + 0.05))) return true;
    return false;
  };
  const count = { maples: 0, pines: 0, scrub: 0, under: 0, reeds: 0, refused: {} as Record<string, number> };
  // (which rule refused a spot, and where: the far bank or the road's side)
  // TALL SCRUB in its place (as in the approved gates' wood: decor, no collider, no perch), away from the trail and the water, so a
  // bank where no trunk may stand still reads as wood
  const no = (why: string, x: number, z: number, yaw: number, k: number) => {
    if (offTrail(x, z) > F.scrub.trail && !low(x, z) && slope(x, z) <= 45 && !wet(x, z, F.scrub.water)) {
      P.decor('maple', x, z, { yaw, scale: r3((F.scrub.scale[0] + (F.scrub.scale[1] - F.scrub.scale[0]) * k) * (hill(x, z) ? F.scrub.hill : 1)), tag: 'shrub' });
      count.scrub++;
    }
    const key = `${far(x, z) ? 'far' : 'near'} ${why}`;
    count.refused[key] = (count.refused[key] ?? 0) + 1;
  };
  for (const t of throws) {
    const { x, z } = t;
    if (offTrail(x, z) < W.trail || lens(x, z)) continue;
    // maples by the water, pines up the slope
    const up = far(x, z) ? Math.max(0, Math.min(1, (x - mid(z) - 8) / 28)) : 0.35;
    const kind = t.a < 0.22 + 0.4 * up ? ('pine' as const) : ('maple' as const);
    const R = W[kind];
    const scale = r3(R[0] + (R[1] - R[0]) * t.b);
    // two maples and one pine of World Art's (fewer kinds, fewer draws): its cultivar hash
    let seed = t.seed;
    for (;; seed++) {
      const h = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
      if (kind === 'pine' ? h % 2 === 0 : (h >>> 7) % 6 < 2) break;
    }
    const r = trunkBaseRadius(kind, scale, seed) as number;
    if (crowded(x, z, r)) continue;
    cell.set(key(x, z), [...(cell.get(key(x, z)) ?? []), [x, z, r]]);
    const y = th(x, z);
    if (y < F.floor) continue;
    const why = slope(x, z) > W.slope ? 'slope' : wet(x, z, W.water) ? 'water' : contain(x, z) < W.rim + r ? 'rim' : null;
    if (why) { no(why, x, z, t.b * 6.283, t.a); continue; }
    if (routes.some((p) => segD(x, z, p.pts) < p.half + 1.5 + r)) { no('route', x, z, t.b * 6.283, t.a); continue; }
    if (solids.some((s) => Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < W.gap + r) || (preBank?.removed.some((bx) => Math.max(bx.min.x - x, x - bx.max.x, bx.min.z - z, z - bx.max.z) < W.gap + r) ?? false)) { no('gap', x, z, t.b * 6.283, t.a); continue; }
    // (keep trunks off the old rocks at x 88-92, z 392-403 so nobody is pinched between a rock and a trunk)
    if (x >= 87 && x <= 93.5 && z >= 392 && z <= 404) { no('rock', x, z, t.b * 6.283, t.a); continue; }
    P.decor(kind, x, z, { y, scale, seed, yaw: r3(t.b * 6283) / 1000, tag: 'gates-wood' });
    // (its column's top is inside the drawn tree: never a place to stand or a hold — contract, `Solid.slideTop`)
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
    if (kind === 'pine') count.pines++;
    else count.maples++;
  }
  // ------------------------------------------------------------------------------------------------ the undergrowth, the reeds (decor only)
  const spot = (pass: number, i: number, j: number) => new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + pass * 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
  const sow = (pass: number, size: number, where: (x: number, z: number) => boolean) => {
    for (let j = Math.floor(F.far.z0 / size); j * size < F.far.z1; j++)
      for (let i = Math.floor(-40 / size); i * size < F.far.xMax; i++) {
        const q = spot(pass, i, j);
        const x = r3((i + q.next()) * size);
        const z = r3((j + q.next()) * size);
        if (!where(x, z) || th(x, z) < F.floor || clearing(x, z) || offTrail(x, z) < F.under.trail || slope(x, z) > 45 || wet(x, z, 0.5)) continue;
        if (solids.some((s) => s.tag !== 'trunk' && x > s.box.min.x - 0.4 && x < s.box.max.x + 0.4 && z > s.box.min.z - 0.4 && z < s.box.max.z + 0.4)) continue;
        const k = low(x, z) ? 1 : q.next();
        const yaw = r3(q.range(0, Math.PI * 2));
        if (k < 0.3) P.decor('maple', x, z, { yaw, scale: r3(q.range(0.5, 0.8) * (pass === 2 ? F.under.hill : 1)), tag: 'shrub' });
        else if (k < 0.55) P.decor('grass', x, z, { yaw, scale: r3(q.range(0.8, 1.25)), tag: 'bush' });
        else P.decor('grass', x, z, { yaw, scale: r3(q.range(0.7, 1.1)), tag: 'fern' });
        count.under++;
      }
  };
  sow(1, F.under.cell, (x, z) => grows(x, z) && !hill(x, z));
  sow(2, F.under.hillCell, hill);
  for (const c of GATES_FORK_ON.on ? F.reeds.z : F.reeds.alone)
    for (let j = 0; j * F.reeds.cell < 2 * F.reeds.half; j++)
      for (let i = 0; i < 14; i++) {
        const q = spot(3, i + Math.round(c), j);
        const z = r3(c - F.reeds.half + (j + q.next()) * F.reeds.cell);
        const x = r3(mid(z) - 7 + (i + q.next()) * F.reeds.cell);
        if (!phys.waterAt(x, z)) continue;
        P.decor('reeds', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(1.4, 2)) });
        count.reeds++;
      }
  // ------------------------------------------------------------------------------------------------ the slow ground
  const rocks = solids.filter((s) => s.material === 'rock' && s.tag !== 'stepping-stone');
  for (const [x0, z0, x1, z1] of GATES_FORK_ON.on ? FAR_BANK_DENSE : FAR_BANK_DENSE_ALONE) {
    const gr = P.range(x0, z0, x1, z1);
    const top = rocks.reduce((m, s) => (s.box.max.x > x0 - 1 && s.box.min.x < x1 + 1 && s.box.max.z > z0 - 1 && s.box.min.z < z1 + 1 ? Math.max(m, s.box.max.y + F.top.rock) : m), gr.max + F.top.ground);
    P.out.zones.push({ kind: 'thicket', box: box3(x0, r3(Math.max(gr.min - 1, F.floor)), z0, x1, r3(top), z1), tag: 'far-bank', dense: true });
  }
  // ------------------------------------------------------------------------------------------------ the posts (the Mechanics Lead's)
  const red = (id: number, x: number, z: number, look: XZ) => ({ id, kind: 'ninja' as const, class: 'blade' as const, pos: feet(th, x, z), yaw: Math.atan2(look[0] - x, look[1] - z) });
  P.out.squads.push(
    { key: 'FB1', members: [red(2108, 87, 312, [96, 311])] },
    { key: 'FB3', members: [red(2110, 95.5, 386, [90, 382]), red(2111, 98.5, 386.5, [90, 382])] },
    { key: 'FB4', members: [red(2112, 100, 418.5, [106, 415])] },
    // THE GATES' ENTRY: three who reach him one after another between the posts; the first has his back to the way he comes
    // and is the only one seen from the road's start; the second stands just outside the posts, out of the first's sight
    { key: 'GE', members: [red(2113, 1.7, 267.8, [5, 274]), red(2114, 8.2, 279.9, [5, 274]), red(2115, 15, 281, [5, 274])] },
  );
  // (the ronin's place, id 2109, group 235, until the user has met him on his own page)
  P.out.omittedSquads = [{ at: 1, size: 1, key: 'FB2 (the ronin, (90, 346))' }];
  P.out.checks.farBank = count;
  return P.out;
}
