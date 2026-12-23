// THE HUNTERS' FOREST, AS DRAWN (the user's approved sheet `forest-hunt-heard.png`, 2026-12-21) — generated from the design's
// own scripts (`shots/forest-maze/scripts/export_forest.py`: hex3final's placement, seed 11, an 18.5 m jittered hex + the D8 nest +
// three corner hunters). NEW (post-stretch) coordinates, metres. Data only: `forestHunt.ts` builds it on the level.
//
// THE BIGGER VALLEY (the user's map `new-valley-draft3.png`, 2026-12-22): the lit way as he plays it now from the stair to J17,
// then east over the river (B1W → B1E), up the broad slope cut into the cliff on the east bank (E1 → E2), and back over the second bridge (B2E → B2W) to the village (X1). The side trails, the short way and the hunters came after it.
// Never a height here: `forestHunt.ts` takes each from the finished ground (the high ground is lifted first).
import { GRAVEYARD } from './mournersOn';
/** `graves`: only with the Mourners' graveyard (true), only without it (false); absent: always */
type WithGraves = { graves?: boolean };
export type ForestNodeKind = 'entry' | 'junction' | 'deadEnd' | 'glade' | 'exit';
/** (no clump of canes at any node's centre — the contract's `island`: the user: "I dont like the bamboo in the way of the path") */
export type ForestNode = { id: string; kind: ForestNodeKind; x: number; z: number; r: number } & WithGraves;
export type ForestTrail = WithGraves & { a: string; b: string; lit: boolean; bridge?: boolean; /** over the gorge: the path keeps its two ends, nothing is laid between */ gap?: boolean; pts: [number, number][] };
/** `id`, `group`: his own for good, as the save knows him. Never change, swap or give one again: a new post takes the next free number, a post that goes takes his with him */
export type ForestPost = { id: number; group: number; x: number; z: number; kind: 'lone' | 'nest' };
const DRAWN = {
  /** the trail graph's nodes: each a clearing of radius `r` (the glade 8 m, the camps' places 7 m: room for a red squad, or a blue heavy's blade) */
  nodes: [
    { id: 'S0', kind: 'entry' as ForestNodeKind, x: 22.0, z: 563.0, r: 4.5 },
    { id: 'J1', kind: 'junction' as ForestNodeKind, x: 10.0, z: 576.0, r: 4.5 },
    { id: 'J2', kind: 'junction' as ForestNodeKind, x: -18.0, z: 574.5, r: 4.5 },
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
    { id: 'J0', kind: 'deadEnd' as ForestNodeKind, x: 9.0, z: 592.5, r: 4.0 },
    { id: 'J4', kind: 'junction' as ForestNodeKind, x: 44.1, z: 563.6, r: 2.5 },
    { id: 'J5', kind: 'junction' as ForestNodeKind, x: 59.9, z: 583.1, r: 2.5 },
    { id: 'J6', kind: 'junction' as ForestNodeKind, x: 45.9, z: 599.3, r: 2.5 },
    { id: 'J20', kind: 'junction' as ForestNodeKind, x: 58.0, z: 614.0, r: 2.5 },
    { id: 'J22', kind: 'junction' as ForestNodeKind, x: 58.0, z: 626.8, r: 2.5 },
    { id: 'BN', kind: 'deadEnd' as ForestNodeKind, x: 0.5, z: 630.0, r: 4.0 },
    { id: 'K2', kind: 'junction' as ForestNodeKind, x: 23.0, z: 638.3, r: 7.0 },
    { id: 'J18', kind: 'junction' as ForestNodeKind, x: 51.5, z: 638.5, r: 4.5 },
    { id: 'J21', kind: 'junction' as ForestNodeKind, x: 60.5, z: 631.6, r: 3.5 },
    { id: 'C3', kind: 'junction' as ForestNodeKind, x: 95.0, z: 612.5, r: 8.5 },
    { id: 'J19', kind: 'junction' as ForestNodeKind, x: 97.0, z: 595.0, r: 4.5 },
    { id: 'D1', kind: 'deadEnd' as ForestNodeKind, x: -22.0, z: 563.5, r: 4.0 },
    { id: 'GS', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 571.0, r: 4.0 },
    { id: 'GN', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 609.0, r: 4.0 },
    { id: 'D4', kind: 'deadEnd' as ForestNodeKind, x: -57.0, z: 599.0, r: 4.0 },
    { id: 'D5', kind: 'deadEnd' as ForestNodeKind, x: -37.0, z: 650.0, r: 4.0 },
    { id: 'D6', kind: 'deadEnd' as ForestNodeKind, x: 58.0, z: 651.0, r: 3.0 },
    { id: 'D8', kind: 'deadEnd' as ForestNodeKind, x: 4.0, z: 651.5, r: 4.0 },
    { id: 'D9', kind: 'deadEnd' as ForestNodeKind, x: 95.0, z: 586.0, r: 4.0, graves: false },
    // THE LOOKOUT on the cliff's edge, over the whole maze (the user: "It will be cool to look out over the bamboo maze"): the
    // trail ends at the foot of the ledge's way up (snowRocks.ts), and he walks on south to its top
    { id: 'LK', kind: 'deadEnd' as ForestNodeKind, x: 55.2, z: 668.5, r: 4.0 },
    { id: 'D10', kind: 'deadEnd' as ForestNodeKind, x: 102.0, z: 567.0, r: 4.0, graves: false },
    // (the way into the Mourners' clearing: it ends at the oval's north-east edge, so that he walks up to their backs and the ronin's floor
    // lies beside his way, not across it)
    { id: 'D10', kind: 'deadEnd' as ForestNodeKind, x: 105.5, z: 578.0, r: 3.0, graves: true },
  ] as readonly ForestNode[],
  /** the camps' places below the cliff, open ground until the camps are built (none above it: the walk up there is the gatekeepers') */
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
    // THE MOURNERS' CLEARING on the far bank (the user's graveyard): an oval of 24 × 34 m round (98, 563) and the hollow's mouth, as
    // discs; the ring round it stays thick (`mourners.ts` has the same discs, for the growth south of the hunt)
    { x: 98.0, z: 563.0, r: 12.0, graves: true },
    { x: 98.0, z: 567.0, r: 11.3, graves: true },
    { x: 98.0, z: 570.0, r: 9.75, graves: true },
    { x: 98.0, z: 571.53, r: 8.47, graves: true },
    { x: 107.5, z: 563.0, r: 9.0, graves: true },
    { x: 108.5, z: 569.5, r: 4.5, graves: true },
    { x: 110.2, z: 572.6, r: 2.3, graves: true },
    // (the hollow's back: the hunt's ground reaches into it)
    { x: 117.0, z: 564.5, r: 6.5, graves: true },
    { x: 113.4, z: 569.5, r: 3.6, graves: true },
    { x: 111.8, z: 573.2, r: 1.8, graves: true },
    // (the two northern corners of the ronin's floor, 18 × 12 m, which reach past the oval)
    { x: 91.0, z: 574.5, r: 4.5, graves: true },
    { x: 103.2, z: 574.7, r: 4.0, graves: true },
    // (the view in: from the trail's last metres to the graves and the five no cane stands in the way; north of it the ring is closed)
    { x: 102.8, z: 579.0, r: 3.0, graves: true },
    { x: 105.6, z: 576.6, r: 3.0, graves: true },
    { x: 108.0, z: 573.9, r: 2.6, graves: true },
    // (… and the corner between the trail's end and the rock, and the strip toward the tree)
    { x: 108.7, z: 576.9, r: 2.9, graves: true },
    { x: 103.0, z: 581.6, r: 2.2, graves: true },
    // (and two slips of bamboo at the rock's foot: from 4 to 6 m up the trail they stood before the graves at the back of the hollow)
    { x: 111.2, z: 574.9, r: 1.4, graves: true },
    { x: 108.9, z: 579.2, r: 1.3, graves: true },
  ] as readonly ({ x: number; z: number; r: number } & WithGraves)[],
  /** the trails: centre lines (x, z), meandered as drawn — `smoothWay` makes one flowing curve of the lit way; `lit` = the lit way (the way of rest and rewards); `bridge`: straight
   *  over a river deck, bank to bank */
  trails: [
    { a: 'S0', b: 'J1', lit: true, pts: [[22.0, 563.0], [17.63, 565.33], [16.0, 570.0], [10.0, 576.0]] as [number, number][] },
    { a: 'J1', b: 'J2', lit: true, pts: [[10.00, 576.00], [3.00, 578.50], [-4.00, 580.00], [-11.00, 577.50], [-18.00, 574.50]] as [number, number][] },
    { a: 'J2', b: 'J3', lit: true, pts: [[-18.00, 574.50], [-24.00, 577.50], [-26.00, 584.00], [-24.50, 590.50], [-21.00, 596.00]] as [number, number][] },
    { a: 'J3', b: 'J8', lit: true, pts: [[-21.0, 596.0], [-17.0, 602.0], [-14.0, 609.0]] as [number, number][] },
    { a: 'J8', b: 'J9', lit: true, pts: [[-14.0, 609.0], [-22.0, 613.0], [-27.0, 619.0], [-34.0, 618.0]] as [number, number][] },
    // (through the lantern glade on a drawn arc of 6 m: the rock wall stands close, and a bend the smoothing has to round there
    // shrinks until the way misses the glade)
    { a: 'J9', b: 'G', lit: true, pts: [[-34.0, 618.0], [-43.4, 611.1], [-44.4, 610.5], [-45.5, 610.1], [-46.7, 609.9], [-47.9, 610.0], [-49.0, 610.2], [-50.1, 610.7], [-51.1, 611.4], [-51.9, 612.3], [-52.5, 613.3]] as [number, number][] },
    { a: 'G', b: 'J11', lit: true, pts: [[-52.5, 613.3], [-52.9, 614.4], [-53.1, 615.6], [-53.0, 616.8], [-52.8, 617.9], [-52.3, 619.0], [-51.6, 620.0], [-50.8, 620.8], [-39.0, 630.0]] as [number, number][] },
    { a: 'J11', b: 'J13', lit: true, pts: [[-39.0, 630.0], [-37.44, 635.08], [-33.0, 638.0], [-26.0, 640.0], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'J13', lit: true, pts: [[9.0, 641.0], [3.93, 640.79], [0.0, 644.0], [-4.48, 647.22], [-10.0, 647.0], [-14.65, 644.23], [-20.0, 645.0]] as [number, number][] },
    { a: 'J12', b: 'K2', lit: true, pts: [[9.00, 641.00], [14.23, 640.64], [18.00, 637.00], [23.00, 638.30]] as [number, number][] },
    { a: 'K2', b: 'J17', lit: true, pts: [[23.00, 638.30], [29.00, 641.50], [36.00, 643.50], [42.00, 641.00]] as [number, number][] },
    { a: 'J17', b: 'J18', lit: true, pts: [[42.00, 641.00], [46.50, 638.00], [51.50, 638.50]] as [number, number][] },
    { a: 'J18', b: 'J21', lit: true, pts: [[51.50, 638.50], [56.00, 637.20], [58.40, 634.20], [60.50, 631.60]] as [number, number][] },
    { a: 'J21', b: 'B1W', lit: true, pts: [[60.50, 631.60], [64.00, 630.00]] as [number, number][] },
    { a: 'B1W', b: 'B1E', lit: true, bridge: true, pts: [[64.0, 630.0], [88.0, 630.0]] as [number, number][] },
    { a: 'B1E', b: 'E1', lit: true, pts: [[88.0, 630.0], [91.5, 630.6], [96.0, 634.5], [101.0, 641.5], [105.0, 650.0]] as [number, number][] },
    { a: 'E1', b: 'E2', lit: true, pts: [[105.0, 650.0], [105.8, 662.0], [104.2, 674.0], [105.0, 685.0]] as [number, number][] },
    { a: 'E2', b: 'B2E', lit: true, pts: [[105.0, 685.0], [106.4, 688.0], [105.6, 690.4], [103.0, 691.0]] as [number, number][] },
    // (THE GORGE: from rim to rim, no trail laid between — `gap`: the path keeps its two ends only)
    { a: 'B2E', b: 'B2W', lit: true, bridge: true, gap: true, pts: [[103.0, 691.0], [57.0, 691.0]] as [number, number][] },
    { a: 'B2W', b: 'L0', lit: true, pts: [[57.0, 691.0], [53.0, 690.0]] as [number, number][] },
    { a: 'L0', b: 'X1', lit: true, pts: [[53.0, 690.0], [49.0, 688.4], [44.0, 686.6], [39.5, 684.6], [36.8, 681.6], [30.5, 670.5], [25.0, 667.6], [16.0, 668.4], [9.0, 669.2], [5.0, 669.6], [0.5, 670.6], [-1.0, 674.2], [0.0, 679.5]] as [number, number][] },
    // THE SHORT WAY from the start (the user: "offer two paths at the start of the bamboo maze"): three bends to the first bridge.
    // The first way is the long one, through the first camp and the lantern glade. No trail joins the two between start and bridge:
    // a trail across the straight line is what made cutting it cheap
    { a: 'S0', b: 'J4', lit: true, pts: [[22.00, 563.00], [25.17, 565.41], [28.79, 567.00], [32.71, 566.59], [36.40, 565.10], [40.16, 563.80], [44.11, 563.62]] as [number, number][] },
    { a: 'J4', b: 'J5', lit: true, pts: [[44.11, 563.62], [47.82, 565.00], [50.55, 567.85], [52.57, 571.28], [54.79, 573.26], [57.89, 575.74], [59.88, 579.15], [59.90, 583.08]] as [number, number][] },
    { a: 'J5', b: 'J6', lit: true, pts: [[59.90, 583.08], [57.96, 586.51], [54.54, 588.43], [49.66, 589.38], [46.55, 591.78], [45.10, 595.44], [45.88, 599.28]] as [number, number][] },
    { a: 'J6', b: 'J20', lit: true, pts: [[45.88, 599.28], [48.65, 602.08], [52.23, 603.81], [56.41, 606.44], [58.00, 610.02], [58.00, 614.00]] as [number, number][] },
    // (over the brook on its small bridge, straight along z)
    { a: 'J20', b: 'J22', lit: true, bridge: true, pts: [[58.00, 614.00], [58.00, 626.80]] as [number, number][] },
    { a: 'J22', b: 'J21', lit: true, pts: [[58.00, 626.80], [58.71, 629.49], [60.50, 631.60]] as [number, number][] },
    // the side trails, unlit: ways round, and dead ends (`D…`, GS, GN)
    { a: 'J3', b: 'J0', lit: false, pts: [[-21.00, 596.00], [-16.00, 595.00], [-13.00, 591.00], [-8.00, 593.20], [-3.00, 597.00], [3.00, 594.50], [9.00, 592.50]] as [number, number][] },
    { a: 'BN', b: 'J12', lit: false, pts: [[0.50, 630.00], [5.00, 635.00], [9.00, 641.00]] as [number, number][] },
    { a: 'J2', b: 'D1', lit: false, pts: [[-18.00, 574.50], [-20.50, 568.50], [-22.00, 563.50]] as [number, number][] },
    { a: 'J2', b: 'GS', lit: false, pts: [[-18.00, 574.50], [-24.00, 570.50], [-31.00, 570.00], [-37.00, 571.00]] as [number, number][] },
    { a: 'J9', b: 'GN', lit: false, pts: [[-34.00, 618.00], [-33.40, 615.20], [-33.90, 612.20], [-37.00, 609.00]] as [number, number][] },
    { a: 'G', b: 'D4', lit: false, pts: [[-52.50, 613.30], [-55.40, 611.30], [-57.00, 607.00], [-57.00, 599.00]] as [number, number][] },
    { a: 'J9', b: 'J11', lit: false, pts: [[-34.00, 618.00], [-32.00, 624.00], [-36.67, 625.63], [-39.00, 630.00]] as [number, number][] },
    { a: 'J13', b: 'D5', lit: false, pts: [[-20.00, 645.00], [-25.20, 648.50], [-31.00, 652.00], [-37.00, 650.00]] as [number, number][] },
    { a: 'J12', b: 'D8', lit: false, pts: [[9.00, 641.00], [13.00, 646.50], [9.00, 651.00], [4.00, 651.50]] as [number, number][] },
    { a: 'J18', b: 'D6', lit: false, pts: [[51.50, 638.50], [55.00, 645.00], [58.00, 651.00]] as [number, number][] },
    { a: 'B1E', b: 'C3', lit: false, pts: [[88.00, 630.00], [92.00, 623.00], [95.00, 612.50]] as [number, number][] },
    { a: 'C3', b: 'J19', lit: false, pts: [[95.00, 612.50], [102.00, 603.00], [97.00, 595.00]] as [number, number][] },
    { a: 'J19', b: 'D9', lit: false, graves: false, pts: [[97.00, 595.00], [95.00, 586.00]] as [number, number][] },
    { a: 'J19', b: 'D10', lit: false, graves: false, pts: [[97.00, 595.00], [103.00, 588.00], [97.00, 577.00], [102.00, 567.00]] as [number, number][] },
    { a: 'J19', b: 'D10', lit: false, graves: true, pts: [[97.00, 595.00], [101.60, 591.40], [105.20, 587.00], [106.40, 582.00], [105.50, 578.00]] as [number, number][] },
    { a: 'L0', b: 'LK', lit: false, pts: [[53.0, 690.0], [54.4, 684.0], [54.2, 673.0], [55.2, 668.5]] as [number, number][] },
  ] as readonly ForestTrail[],
  /** the lit way, node by node, to the village */
  litWay: ['S0', 'J1', 'J2', 'J3', 'J8', 'J9', 'G', 'J11', 'J13', 'J12', 'K2', 'J17', 'J18', 'J21', 'B1W', 'B1E', 'E1', 'E2', 'B2E', 'B2W', 'L0', 'X1'],
  /** the second lit way, the short one: from the start by three bends and the brook's small bridge, to the first bridge, where it meets the first */
  secondWay: ['S0', 'J4', 'J5', 'J6', 'J20', 'J22', 'J21'],
  /** a walk between two places with no trail drawn (GS → GN, the old run gap): none in step 1 */
  gap: null as { a: string; b: string } | null,
  /** the white hunters: all below the cliff, each alone, none in a camp's clearing, within 26 m of the lookout's crag or by the crossing;
   *  none within 24 m of the hidden cave behind D5 or of its way in, (-40.4, 652) to (-52, 648); none where the old run gap is filled in after they are placed (forestRunGap.ts: x -44 … -30, z 570 … 610) */
  posts: [
    { id: 2400, group: 400, x: 69, z: 562, kind: 'lone' },
    { id: 2401, group: 401, x: 38, z: 607, kind: 'lone' },
    { id: 2402, group: 402, x: 42, z: 568, kind: 'lone' },
    { id: 2403, group: 403, x: -27, z: 575, kind: 'lone' },
    { id: 2404, group: 404, x: 3, z: 570, kind: 'lone' },
    { id: 2405, group: 405, x: 29, z: 614, kind: 'lone' },
    { id: 2406, group: 406, x: 24, z: 595, kind: 'lone' },
    { id: 2407, group: 407, x: -29, z: 564, kind: 'lone' },
    { id: 2408, group: 408, x: -9, z: 564, kind: 'lone' },
    { id: 2409, group: 409, x: 15, z: 582, kind: 'lone' },
    { id: 2410, group: 410, x: 42, z: 583, kind: 'lone' },
    { id: 2411, group: 411, x: 17, z: 604, kind: 'lone' },
    { id: 2412, group: 412, x: 29, z: 585, kind: 'lone' },
    { id: 2413, group: 413, x: -5, z: 589, kind: 'lone' },
    { id: 2414, group: 414, x: 53, z: 585, kind: 'lone' },
    { id: 2415, group: 415, x: 69, z: 582, kind: 'lone' },
    { id: 2416, group: 416, x: 67, z: 595, kind: 'lone' },
    { id: 2417, group: 417, x: 17, z: 615, kind: 'lone' },
    { id: 2418, group: 418, x: -41, z: 567, kind: 'lone' },
    { id: 2419, group: 419, x: 67, z: 606, kind: 'lone' },
    { id: 2420, group: 420, x: -2, z: 602, kind: 'lone' },
    { id: 2421, group: 421, x: 55, z: 600, kind: 'lone' },
    { id: 2422, group: 422, x: -2, z: 650, kind: 'lone' },
    { id: 2423, group: 423, x: 36, z: 595, kind: 'lone' },
    { id: 2424, group: 424, x: -29, z: 613, kind: 'lone' },
    { id: 2425, group: 425, x: -10, z: 621, kind: 'lone' },
    { id: 2426, group: 426, x: 7, z: 629, kind: 'lone' },
    { id: 2427, group: 427, x: 1, z: 613, kind: 'lone' },
    { id: 2428, group: 428, x: -5, z: 632, kind: 'lone' },
    { id: 2429, group: 429, x: 37, z: 628, kind: 'lone' },
    { id: 2430, group: 430, x: -30, z: 629, kind: 'lone' },
    { id: 2431, group: 431, x: 46, z: 615, kind: 'lone' },
    { id: 2432, group: 432, x: 100, z: 631, kind: 'lone' },
    { id: 2433, group: 433, x: -19, z: 631, kind: 'lone' },
    { id: 2434, group: 434, x: 108, z: 642, kind: 'lone' },
    { id: 2435, group: 435, x: 92, z: 646, kind: 'lone' },
    { id: 2436, group: 436, x: -16, z: 649, kind: 'lone' },
    { id: 2437, group: 437, x: 17, z: 655, kind: 'lone' },
  ] as readonly ForestPost[],
  /** lanterns: lit along the way — at its true exits, round the glade, at both bridges' heads, up the climb, at the village */
  lanterns: [
    { x: 6.2, z: 579.07, lit: true },
    // (the fork: one beside each way, both in sight of the start)
    { x: 14.2, z: 566.4, lit: true },
    { x: 29.7, z: 569.5, lit: true },
    { x: 45.7, z: 561.5, lit: true },
    { x: 58.0, z: 572.6, lit: true },
    { x: 57.6, z: 589.8, lit: true },
    { x: 42.7, z: 596.6, lit: true },
    { x: 58.2, z: 604.9, lit: true },
    { x: -28.4, z: 580.5, lit: true },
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
    { x: 46.6, z: 640.6, lit: true },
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
/** a list with the graveyard and without it, chosen when it is READ: a test may turn the switch at any time */
const byGraves = <T extends WithGraves>(all: readonly T[]) => {
  const [on, off] = [all.filter((q) => q.graves !== false), all.filter((q) => q.graves !== true)];
  return (): readonly T[] => (GRAVEYARD.on ? on : off);
};
const [nodes, opens, trails] = [byGraves(DRAWN.nodes), byGraves(DRAWN.opens), byGraves(DRAWN.trails)];
export const FOREST_DESIGN = {
  ...DRAWN,
  get nodes() { return nodes(); },
  get opens() { return opens(); },
  get trails() { return trails(); },
};
