// THE HUNTERS' FOREST, AS DRAWN (the user's approved sheet `forest-hunt-heard.png`, 2026-12-21) — generated from the design's
// own scripts (`shots/forest-maze/scripts/export_forest.py`: hex3final's placement, seed 11, an 18.5 m jittered hex + the D8 nest +
// three corner hunters). NEW (post-stretch) coordinates, metres. Data only: `forestHunt.ts` builds it on the level.
//
// THE BIGGER VALLEY (the user's map `new-valley-draft3.png`, 2026-12-22): the lit way as he plays it now from the stair to J17,
// then east over the river (B1W → B1E), up the broad slope cut into the cliff on the east bank (E1 → E2), and back over the second bridge (B2E → B2W) to the village (X1). STEP 1: this way alone, no side trail and no hunter.
// Never a height here: `forestHunt.ts` takes each from the finished ground (the high ground is lifted first).
export type ForestNodeKind = 'entry' | 'junction' | 'deadEnd' | 'glade' | 'exit';
/** (no clump of canes at any node's centre — the contract's `island`: the user: "I dont like the bamboo in the way of the path") */
export type ForestNode = { id: string; kind: ForestNodeKind; x: number; z: number; r: number };
export type ForestTrail = { a: string; b: string; lit: boolean; bridge?: boolean; /** over the gorge: the path keeps its two ends, nothing is laid between */ gap?: boolean; pts: [number, number][] };
export type ForestPost = { x: number; z: number; kind: 'lone' | 'nest'; group: number };
export const FOREST_DESIGN = {
  /** the trail graph's nodes: each a clearing of radius `r` (the glade 8 m, the camps' places 7 m: room for a red squad, or a blue heavy's blade) */
  nodes: [
    { id: 'S0', kind: 'entry' as ForestNodeKind, x: 22.0, z: 563.0, r: 4.5 },
    { id: 'J1', kind: 'junction' as ForestNodeKind, x: 10.0, z: 576.0, r: 4.5 },
    { id: 'J2', kind: 'junction' as ForestNodeKind, x: -25.0, z: 572.4, r: 4.5 },
    { id: 'J3', kind: 'junction' as ForestNodeKind, x: -21.0, z: 596.0, r: 7.0 },
    { id: 'J8', kind: 'junction' as ForestNodeKind, x: -14.0, z: 609.0, r: 4.5 },
    { id: 'J9', kind: 'junction' as ForestNodeKind, x: -34.0, z: 618.0, r: 4.5 },
    { id: 'G', kind: 'glade' as ForestNodeKind, x: -52.5, z: 614.0, r: 8.0 },
    { id: 'J11', kind: 'junction' as ForestNodeKind, x: -39.0, z: 630.0, r: 4.5 },
    { id: 'J13', kind: 'junction' as ForestNodeKind, x: -20.0, z: 645.0, r: 4.5 },
    { id: 'J12', kind: 'junction' as ForestNodeKind, x: 9.0, z: 641.0, r: 4.5 },
    { id: 'J17', kind: 'junction' as ForestNodeKind, x: 42.0, z: 641.0, r: 4.5 },
    { id: 'B1W', kind: 'junction' as ForestNodeKind, x: 64.0, z: 630.0, r: 4.5 },
    { id: 'B1E', kind: 'junction' as ForestNodeKind, x: 88.0, z: 630.0, r: 4.5 },
    { id: 'E1', kind: 'junction' as ForestNodeKind, x: 105.0, z: 650.0, r: 7.5 },
    { id: 'E2', kind: 'junction' as ForestNodeKind, x: 105.0, z: 685.0, r: 4.5 },
    { id: 'B2E', kind: 'junction' as ForestNodeKind, x: 103.0, z: 691.0, r: 3.0 },
    { id: 'B2W', kind: 'junction' as ForestNodeKind, x: 57.0, z: 691.0, r: 4.5 },
    { id: 'L0', kind: 'junction' as ForestNodeKind, x: 53.0, z: 690.0, r: 3.0 },
    { id: 'X1', kind: 'exit' as ForestNodeKind, x: 0.0, z: 679.5, r: 4.5 },
    // the side trails' places (the user: "we should add secondary trails to make it a proper maze")
    { id: 'J0', kind: 'junction' as ForestNodeKind, x: 2.0, z: 594.0, r: 4.5 },
    { id: 'J4', kind: 'junction' as ForestNodeKind, x: 30.5, z: 576.3, r: 4.5 },
    { id: 'J5', kind: 'junction' as ForestNodeKind, x: 48.5, z: 575.0, r: 4.5 },
    { id: 'J6', kind: 'junction' as ForestNodeKind, x: 49.0, z: 600.0, r: 4.5 },
    { id: 'J7', kind: 'junction' as ForestNodeKind, x: 29.0, z: 606.0, r: 4.5 },
    { id: 'BS', kind: 'junction' as ForestNodeKind, x: 1.0, z: 613.0, r: 4.5 },
    { id: 'BN', kind: 'junction' as ForestNodeKind, x: 0.5, z: 630.0, r: 4.5 },
    { id: 'K2', kind: 'junction' as ForestNodeKind, x: 30.0, z: 643.5, r: 7.0 },
    { id: 'J18', kind: 'junction' as ForestNodeKind, x: 51.5, z: 645.8, r: 4.5 },
    { id: 'C3', kind: 'junction' as ForestNodeKind, x: 95.0, z: 612.5, r: 8.5 },
    { id: 'J19', kind: 'junction' as ForestNodeKind, x: 97.0, z: 595.0, r: 4.5 },
    { id: 'D1', kind: 'deadEnd' as ForestNodeKind, x: -22.0, z: 563.5, r: 4.0 },
    { id: 'GS', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 571.0, r: 4.0 },
    { id: 'GN', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 609.0, r: 4.0 },
    { id: 'D2', kind: 'deadEnd' as ForestNodeKind, x: 52.0, z: 564.0, r: 4.0 },
    { id: 'D3', kind: 'deadEnd' as ForestNodeKind, x: 40.0, z: 618.0, r: 4.0 },
    { id: 'D4', kind: 'deadEnd' as ForestNodeKind, x: -57.0, z: 599.0, r: 4.0 },
    { id: 'D5', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 650.0, r: 4.0 },
    { id: 'D6', kind: 'deadEnd' as ForestNodeKind, x: 58.0, z: 651.0, r: 3.0 },
    { id: 'D8', kind: 'deadEnd' as ForestNodeKind, x: 4.0, z: 651.5, r: 4.0 },
    { id: 'D9', kind: 'deadEnd' as ForestNodeKind, x: 95.0, z: 586.0, r: 4.0 },
    // THE LOOKOUT on the cliff's edge, over the whole maze (the user: "It will be cool to look out over the bamboo maze"): the
    // trail ends at the foot of the ledge's way up (snowRocks.ts), and he walks on south to its top
    { id: 'LK', kind: 'deadEnd' as ForestNodeKind, x: 55.2, z: 668.5, r: 4.0 },
    { id: 'D10', kind: 'deadEnd' as ForestNodeKind, x: 102.0, z: 567.0, r: 4.0 },
  ] as readonly ForestNode[],
  /** the camps' places below the cliff, open ground until the camps are built (the fourth's is above it) */
  camps: ['J3', 'K2', 'C3'],
  /** open ground besides the nodes' clearings, no canes: THE CLIMB, in plain view from the first crossing (the user's wish) —
   *  the line of sight from the bridge's east end (B1E) to the opening's mouth, and the slope between its rock walls */
  opens: [
    // the start: open to both sides alike, so that neither way hides behind canes (first the old way's side, then the new one's)
    { x: 16.5, z: 565.0, r: 5.0 },
    { x: 27.5, z: 565.5, r: 5.0 },
    { x: 94.0, z: 635.5, r: 7.5 },
    { x: 100.5, z: 642.5, r: 8.0 },
    { x: 105.0, z: 657.0, r: 7.5 },
    { x: 105.0, z: 664.0, r: 7.5 },
    { x: 105.0, z: 671.0, r: 7.5 },
    { x: 105.0, z: 678.0, r: 7.5 },
    // two gaps along the lit way where he sees the cliff's face
    { x: 29.5, z: 651.0, r: 5.0 },
    { x: -9.0, z: 651.0, r: 4.5 },
  ] as readonly { x: number; z: number; r: number }[],
  /** the trails: centre lines (x, z), meandered as drawn — `smoothWay` makes one flowing curve of the lit way; `lit` = the lit way (the way of rest and rewards); `bridge`: straight
   *  over a river deck, bank to bank */
  trails: [
    { a: 'S0', b: 'J1', lit: true, pts: [[22.0, 563.0], [17.63, 565.33], [16.0, 570.0], [10.0, 576.0]] as [number, number][] },
    { a: 'J1', b: 'J2', lit: true, pts: [[10.0, 576.0], [4.6, 576.9], [1.0, 580.6], [-4.2, 580.6], [-8.0, 577.6], [-12.5, 576.2], [-17.0, 575.6], [-21.0, 573.0], [-25.0, 572.4]] as [number, number][] },
    { a: 'J2', b: 'J3', lit: true, pts: [[-25.0, 572.4], [-28.6, 574.6], [-29.0, 579.5], [-26.4, 585.0], [-25.6, 590.5], [-21.0, 596.0]] as [number, number][] },
    { a: 'J3', b: 'J8', lit: true, pts: [[-21.0, 596.0], [-17.0, 602.0], [-14.0, 609.0]] as [number, number][] },
    { a: 'J8', b: 'J9', lit: true, pts: [[-14.0, 609.0], [-22.0, 613.0], [-27.0, 619.0], [-34.0, 618.0]] as [number, number][] },
    // (through the lantern glade on a drawn arc of 6 m: the rock wall stands close, and a bend the smoothing has to round there
    // shrinks until the way misses the glade)
    { a: 'J9', b: 'G', lit: true, pts: [[-34.0, 618.0], [-43.4, 611.1], [-44.4, 610.5], [-45.5, 610.1], [-46.7, 609.9], [-47.9, 610.0], [-49.0, 610.2], [-50.1, 610.7], [-51.1, 611.4], [-51.9, 612.3], [-52.5, 613.3]] as [number, number][] },
    { a: 'G', b: 'J11', lit: true, pts: [[-52.5, 613.3], [-52.9, 614.4], [-53.1, 615.6], [-53.0, 616.8], [-52.8, 617.9], [-52.3, 619.0], [-51.6, 620.0], [-50.8, 620.8], [-39.0, 630.0]] as [number, number][] },
    { a: 'J11', b: 'J13', lit: true, pts: [[-39.0, 630.0], [-37.44, 635.08], [-33.0, 638.0], [-26.0, 640.0], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'J13', lit: true, pts: [[9.0, 641.0], [3.93, 640.79], [0.0, 644.0], [-4.48, 647.22], [-10.0, 647.0], [-14.65, 644.23], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'K2', lit: true, pts: [[9.00, 641.00], [14.23, 640.64], [18.00, 637.00], [24.00, 638.50], [30.00, 643.50]] as [number, number][] },
    { a: 'K2', b: 'J17', lit: true, pts: [[30.00, 643.50], [34.00, 646.00], [38.00, 644.50], [42.00, 641.00]] as [number, number][] },
    { a: 'J17', b: 'J18', lit: true, pts: [[42.00, 641.00], [46.00, 645.00], [51.50, 645.80]] as [number, number][] },
    { a: 'J18', b: 'B1W', lit: true, pts: [[51.50, 645.80], [56.50, 642.00], [59.50, 636.00], [61.50, 631.50], [64.00, 630.00]] as [number, number][] },
    { a: 'B1W', b: 'B1E', lit: true, bridge: true, pts: [[64.0, 630.0], [88.0, 630.0]] as [number, number][] },
    { a: 'B1E', b: 'E1', lit: true, pts: [[88.0, 630.0], [91.5, 630.6], [96.0, 634.5], [101.0, 641.5], [105.0, 650.0]] as [number, number][] },
    { a: 'E1', b: 'E2', lit: true, pts: [[105.0, 650.0], [105.8, 662.0], [104.2, 674.0], [105.0, 685.0]] as [number, number][] },
    { a: 'E2', b: 'B2E', lit: true, pts: [[105.0, 685.0], [106.4, 688.0], [105.6, 690.4], [103.0, 691.0]] as [number, number][] },
    // (THE GORGE: from rim to rim, no trail laid between — `gap`: the path keeps its two ends only)
    { a: 'B2E', b: 'B2W', lit: true, bridge: true, gap: true, pts: [[103.0, 691.0], [57.0, 691.0]] as [number, number][] },
    { a: 'B2W', b: 'L0', lit: true, pts: [[57.0, 691.0], [53.0, 690.0]] as [number, number][] },
    { a: 'L0', b: 'X1', lit: true, pts: [[53.0, 690.0], [49.0, 688.4], [44.0, 686.6], [39.5, 684.6], [36.8, 681.6], [30.5, 670.5], [25.0, 667.6], [16.0, 668.4], [9.0, 669.2], [5.0, 669.6], [0.5, 670.6], [-1.0, 674.2], [0.0, 679.5]] as [number, number][] },
    // THE SECOND WAY from the start (the user: "offer two paths at the start of the bamboo maze"): longer, with no guard on it, and
    // back on the lit way north of the first camp
    { a: 'S0', b: 'J4', lit: true, pts: [[22.00, 563.00], [25.00, 568.50], [28.00, 574.00], [30.50, 576.30]] as [number, number][] },
    { a: 'J4', b: 'J5', lit: true, pts: [[30.50, 576.30], [33.00, 577.00], [39.00, 576.00], [44.00, 573.50], [48.50, 575.00]] as [number, number][] },
    { a: 'J5', b: 'J6', lit: true, pts: [[48.50, 575.00], [51.50, 580.00], [52.50, 586.00], [50.50, 592.00], [50.50, 597.50], [49.00, 600.00]] as [number, number][] },
    { a: 'J6', b: 'J7', lit: true, pts: [[49.00, 600.00], [47.00, 602.00], [41.00, 603.50], [35.00, 606.50], [29.00, 606.00]] as [number, number][] },
    { a: 'J7', b: 'BS', lit: true, pts: [[29.00, 606.00], [23.50, 603.30], [18.00, 604.50], [13.00, 608.50], [7.00, 610.00], [1.00, 613.00]] as [number, number][] },
    { a: 'BS', b: 'J8', lit: true, pts: [[1.00, 613.00], [-6.00, 612.00], [-14.00, 609.00]] as [number, number][] },
    // the side trails, unlit: ways round, and dead ends (`D…`, GS, GN)
    { a: 'J3', b: 'J0', lit: false, pts: [[-21.00, 596.00], [-16.05, 595.03], [-13.00, 591.00], [-8.23, 593.23], [-6.00, 598.00], [2.00, 594.00]] as [number, number][] },
    { a: 'J0', b: 'J4', lit: false, pts: [[2.00, 594.00], [7.67, 593.67], [12.00, 590.00], [18.00, 588.00], [24.00, 584.50], [30.50, 576.30]] as [number, number][] },
    { a: 'J5', b: 'D2', lit: false, pts: [[48.50, 575.00], [52.00, 569.50], [52.00, 564.00]] as [number, number][] },
    { a: 'J7', b: 'D3', lit: false, pts: [[29.00, 606.00], [35.00, 612.00], [40.00, 618.00]] as [number, number][] },
    { a: 'BS', b: 'BN', lit: false, pts: [[1.00, 613.00], [0.50, 621.00], [0.50, 630.00]] as [number, number][] },
    { a: 'BN', b: 'J12', lit: false, pts: [[0.50, 630.00], [5.00, 635.00], [9.00, 641.00]] as [number, number][] },
    { a: 'J2', b: 'D1', lit: false, pts: [[-25.00, 572.40], [-24.00, 568.00], [-22.00, 563.50]] as [number, number][] },
    { a: 'J2', b: 'GS', lit: false, pts: [[-25.00, 572.40], [-31.00, 570.00], [-37.00, 571.00]] as [number, number][] },
    { a: 'J9', b: 'GN', lit: false, pts: [[-34.00, 618.00], [-33.40, 615.20], [-33.90, 612.20], [-37.00, 609.00]] as [number, number][] },
    { a: 'G', b: 'D4', lit: false, pts: [[-52.50, 614.00], [-51.00, 607.00], [-52.56, 601.92], [-57.00, 599.00]] as [number, number][] },
    { a: 'J9', b: 'J11', lit: false, pts: [[-34.00, 618.00], [-32.00, 624.00], [-36.67, 625.63], [-39.00, 630.00]] as [number, number][] },
    { a: 'J13', b: 'D5', lit: false, pts: [[-20.00, 645.00], [-25.20, 648.50], [-31.00, 652.00], [-37.00, 650.00]] as [number, number][] },
    { a: 'J12', b: 'D8', lit: false, pts: [[9.00, 641.00], [13.00, 646.50], [9.00, 651.00], [4.00, 651.50]] as [number, number][] },
    { a: 'J18', b: 'D6', lit: false, pts: [[51.50, 645.80], [54.50, 649.50], [58.00, 651.00]] as [number, number][] },
    { a: 'B1E', b: 'C3', lit: false, pts: [[88.00, 630.00], [92.00, 623.00], [95.00, 612.50]] as [number, number][] },
    { a: 'C3', b: 'J19', lit: false, pts: [[95.00, 612.50], [102.00, 603.00], [97.00, 595.00]] as [number, number][] },
    { a: 'J19', b: 'D9', lit: false, pts: [[97.00, 595.00], [95.00, 586.00]] as [number, number][] },
    { a: 'J19', b: 'D10', lit: false, pts: [[97.00, 595.00], [103.00, 588.00], [97.00, 577.00], [102.00, 567.00]] as [number, number][] },
    { a: 'L0', b: 'LK', lit: false, pts: [[53.0, 690.0], [54.4, 684.0], [54.2, 673.0], [55.2, 668.5]] as [number, number][] },
  ] as readonly ForestTrail[],
  /** the lit way, node by node, to the village */
  litWay: ['S0', 'J1', 'J2', 'J3', 'J8', 'J9', 'G', 'J11', 'J13', 'J12', 'K2', 'J17', 'J18', 'B1W', 'B1E', 'E1', 'E2', 'B2E', 'B2W', 'L0', 'X1'],
  /** the second lit way: from the start round by the east, joining the first at its last node */
  secondWay: ['S0', 'J4', 'J5', 'J6', 'J7', 'BS', 'J8'],
  /** a walk between two places with no trail drawn (GS → GN, the old run gap): none in step 1 */
  gap: null as { a: string; b: string } | null,
  /** the hunters' posts (group = the design's group: one per lone hunter, one for a nest): none in step 1 */
  posts: [] as readonly ForestPost[],
  /** lanterns: lit along the way — at its true exits, round the glade, at both bridges' heads, up the climb, at the village */
  lanterns: [
    { x: 6.2, z: 579.07, lit: true },
    // (the fork: one beside each way, both in sight of the start)
    { x: 14.2, z: 566.4, lit: true },
    { x: 29.2, z: 569.6, lit: true },
    { x: 39.5, z: 579.4, lit: true },
    { x: 55.6, z: 583.5, lit: true },
    { x: 47.2, z: 594.0, lit: true },
    { x: 38.5, z: 601.4, lit: true },
    { x: 26.4, z: 608.6, lit: true },
    { x: 15.2, z: 603.2, lit: true },
    { x: 5.2, z: 607.3, lit: true },
    { x: -6.5, z: 615.2, lit: true },
    { x: -32, z: 577.5, lit: true },
    { x: -15.51, z: 599.55, lit: true },
    { x: -18.2, z: 614.01, lit: true },
    { x: -38.89, z: 618.74, lit: true },
    { x: -49.32, z: 620.66, lit: true },
    { x: -35.44, z: 633.28, lit: true },
    { x: -12.81, z: 642.3, lit: true },
    { x: 12.97, z: 638.24, lit: true },
    { x: -45.5, z: 616.6, lit: true },
    { x: -51.5, z: 617, lit: true },
    { x: -59.1, z: 611.2, lit: true },
    { x: -49.07, z: 605.89, lit: true },
    { x: 45.85, z: 643.96, lit: true },
    { x: 63.5, z: 627.1, lit: true },
    { x: 63.5, z: 632.9, lit: true },
    { x: 88.5, z: 627.1, lit: true },
    { x: 87.3, z: 633.2, lit: true },
    { x: 102, z: 650.5, lit: true },
    { x: 108.2, z: 649, lit: true },
    { x: 108.8, z: 662, lit: true },
    { x: 108.8, z: 674, lit: true },
    { x: 101.8, z: 683.4, lit: true },
    { x: 108.4, z: 683.4, lit: true },
    { x: 56.5, z: 687.4, lit: true },
    { x: 56.5, z: 694.6, lit: true },
    { x: 46.8, z: 683.4, lit: true },
    { x: 21, z: 664.8, lit: true },
    { x: 52.0, z: 669.6, lit: true },
    { x: -2.9, z: 680.5, lit: true },
    { x: 2.9, z: 681.5, lit: true },
  ] as readonly { x: number; z: number; lit: boolean }[],
} as const;
