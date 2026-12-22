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
export type ForestTrail = { a: string; b: string; lit: boolean; bridge?: boolean; pts: [number, number][] };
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
    { id: 'J13', kind: 'junction' as ForestNodeKind, x: -20.0, z: 645.0, r: 7.0 },
    { id: 'J12', kind: 'junction' as ForestNodeKind, x: 9.0, z: 641.0, r: 4.5 },
    { id: 'J17', kind: 'junction' as ForestNodeKind, x: 42.0, z: 641.0, r: 4.5 },
    { id: 'B1W', kind: 'junction' as ForestNodeKind, x: 64.0, z: 630.0, r: 4.5 },
    { id: 'B1E', kind: 'junction' as ForestNodeKind, x: 88.0, z: 630.0, r: 4.5 },
    { id: 'E1', kind: 'junction' as ForestNodeKind, x: 105.0, z: 650.0, r: 7.5 },
    { id: 'E2', kind: 'junction' as ForestNodeKind, x: 105.0, z: 686.0, r: 6.5 },
    { id: 'B2E', kind: 'junction' as ForestNodeKind, x: 88.0, z: 691.0, r: 4.5 },
    { id: 'B2W', kind: 'junction' as ForestNodeKind, x: 64.0, z: 691.0, r: 4.5 },
    { id: 'X1', kind: 'exit' as ForestNodeKind, x: 0.0, z: 679.5, r: 4.5 },
  ] as readonly ForestNode[],
  /** the camps' places on the lit way as he plays it now, open until the camps are built (the map's others come with the full
   *  maze: the climb's cut and the village took their spots) */
  camps: ['J3', 'J13'],
  /** open ground besides the nodes' clearings, no canes: THE CLIMB, in plain view from the first crossing (the user's wish) —
   *  the line of sight from the bridge's east end (B1E) to the opening's mouth, and the slope between its rock walls */
  opens: [
    { x: 94.0, z: 635.5, r: 7.5 },
    { x: 100.5, z: 642.5, r: 8.0 },
    { x: 105.0, z: 657.0, r: 7.5 },
    { x: 105.0, z: 664.0, r: 7.5 },
    { x: 105.0, z: 671.0, r: 7.5 },
    { x: 105.0, z: 678.0, r: 7.5 },
  ] as readonly { x: number; z: number; r: number }[],
  /** the trails: centre lines (x, z), meandered as drawn — `smoothWay` makes one flowing curve of the lit way; `lit` = the lit way (the way of rest and rewards); `bridge`: straight
   *  over a river deck, bank to bank */
  trails: [
    { a: 'S0', b: 'J1', lit: true, pts: [[22.0, 563.0], [17.63, 565.33], [16.0, 570.0], [10.0, 576.0]] as [number, number][] },
    { a: 'J1', b: 'J2', lit: true, pts: [[10.0, 576.0], [4.6, 576.9], [1.0, 580.6], [-4.2, 580.6], [-8.0, 577.6], [-12.5, 576.2], [-17.0, 575.6], [-21.0, 573.0], [-25.0, 572.4]] as [number, number][] },
    { a: 'J2', b: 'J3', lit: true, pts: [[-25.0, 572.4], [-28.6, 574.6], [-29.0, 579.5], [-26.4, 585.0], [-25.6, 590.5], [-21.0, 596.0]] as [number, number][] },
    { a: 'J3', b: 'J8', lit: true, pts: [[-21.0, 596.0], [-17.0, 602.0], [-14.0, 609.0]] as [number, number][] },
    { a: 'J8', b: 'J9', lit: true, pts: [[-14.0, 609.0], [-22.0, 613.0], [-27.0, 619.0], [-34.0, 618.0]] as [number, number][] },
    { a: 'J9', b: 'G', lit: true, pts: [[-34.0, 618.0], [-39.0, 615.6], [-44.0, 611.6], [-49.5, 609.8], [-54.5, 611.6]] as [number, number][] },
    { a: 'G', b: 'J11', lit: true, pts: [[-54.5, 611.6], [-57.0, 616.5], [-54.5, 621.8], [-49.0, 624.6], [-43.5, 626.4], [-39.0, 630.0]] as [number, number][] },
    { a: 'J11', b: 'J13', lit: true, pts: [[-39.0, 630.0], [-37.44, 635.08], [-33.0, 638.0], [-26.0, 640.0], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'J13', lit: true, pts: [[9.0, 641.0], [3.93, 640.79], [0.0, 644.0], [-4.48, 647.22], [-10.0, 647.0], [-14.65, 644.23], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'J17', lit: true, pts: [[9.0, 641.0], [14.23, 640.64], [18.0, 637.0], [24.91, 638.95], [30.0, 644.0], [36.44, 644.25], [42.0, 641.0]] as [number, number][] },
    { a: 'J17', b: 'B1W', lit: true, pts: [[42.0, 641.0], [47.5, 641.5], [52.0, 638.0], [56.5, 635.0], [60.0, 631.2], [64.0, 630.0]] as [number, number][] },
    { a: 'B1W', b: 'B1E', lit: true, bridge: true, pts: [[64.0, 630.0], [88.0, 630.0]] as [number, number][] },
    { a: 'B1E', b: 'E1', lit: true, pts: [[88.0, 630.0], [91.5, 630.6], [96.0, 634.5], [101.0, 641.5], [105.0, 650.0]] as [number, number][] },
    { a: 'E1', b: 'E2', lit: true, pts: [[105.0, 650.0], [105.8, 662.0], [104.2, 674.0], [105.0, 686.0]] as [number, number][] },
    { a: 'E2', b: 'B2E', lit: true, pts: [[105.0, 686.0], [101.5, 690.4], [96.0, 692.0], [91.5, 691.2], [88.0, 691.0]] as [number, number][] },
    { a: 'B2E', b: 'B2W', lit: true, bridge: true, pts: [[88.0, 691.0], [64.0, 691.0]] as [number, number][] },
    { a: 'B2W', b: 'X1', lit: true, pts: [[64.0, 691.0], [60.5, 690.4], [56.5, 686.0], [51.0, 683.0], [42.0, 681.0], [36.0, 678.4], [30.0, 678.0], [24.5, 680.2], [18.0, 680.0], [12.0, 677.4], [5.5, 677.2], [0.0, 679.5]] as [number, number][] },
  ] as readonly ForestTrail[],
  /** the lit way, node by node, to the village */
  litWay: ['S0', 'J1', 'J2', 'J3', 'J8', 'J9', 'G', 'J11', 'J13', 'J12', 'J17', 'B1W', 'B1E', 'E1', 'E2', 'B2E', 'B2W', 'X1'],
  /** a walk between two places with no trail drawn (GS → GN, the old run gap): none in step 1 */
  gap: null as { a: string; b: string } | null,
  /** the hunters' posts (group = the design's group: one per lone hunter, one for a nest): none in step 1 */
  posts: [] as readonly ForestPost[],
  /** lanterns: lit along the way — at its true exits, round the glade, at both bridges' heads, up the climb, at the village */
  lanterns: [
    { x: 6.2, z: 579.07, lit: true },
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
    { x: 102, z: 685, lit: true },
    { x: 108.2, z: 685.5, lit: true },
    { x: 88.5, z: 688.1, lit: true },
    { x: 89.5, z: 694.4, lit: true },
    { x: 63.5, z: 688.1, lit: true },
    { x: 63.5, z: 693.9, lit: true },
    { x: 39.8, z: 676.6, lit: true },
    { x: -2.9, z: 680.5, lit: true },
    { x: 2.9, z: 681.5, lit: true },
  ] as readonly { x: number; z: number; lit: boolean }[],
} as const;
