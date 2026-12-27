// THE WALLED VILLAGE (leg 2; the user, 2026-12-22: "a town wall that you cannot climb … it could even have a grate over the
// river", "a proper cobble stone wall, with sentry towers … When you enter, the gate can close behind you and you have to
// clear the village before the second gate lifts on the path out … the wall can turn up, rather than down, and rest against
// the cliff, making the village a proper, walled village"). The ring wall, its towers, the river's grate, both bridges and both
// gateways, as the plain boxes World Art draws from. Its fights and houses are placed in summerFights.ts; the road, the shrine and
// who leaves follow in the build's last step (`townRoad`). Frame: +Y up, −X is EAST (the player's right as he walks north).
//
//  - one line, in order: from the valley rock on the right bank west to the river (z 147); over the river as THE GRATE; up
//    from the grate to the EXIT GATE on the road out (x −22); along the foot of the bank behind the village (z 157) to the
//    tall rock; and from the grate down the village's side of the river, its foot in the water, to the south wall (z 84) and
//    the valley rock there;
//  - THE MAIN GATE stands in the river side at the new bridge's end; the pieces here leave both gateways open: their bars are barred gates of the
//    finished level (summerRoad.ts: `gateBar` 23, `villageExit` 24). `SUMMER_TOWN.shut` puts a plain solid in one instead, for tests without the gates' controller;
//  - every top is slide-off (`slideTop`): nobody stands on, grabs or runs along it (each box ≤ 1.5 m across its short side, the contract's
//    rule for `slideTop`). It is no second lock: only the height keeps him out;
//  - HEIGHT (the Mechanics Lead: 8.2 m over the highest place he can stand within `reach`, 40 m): `top`. It holds only on the ground
//    made for it: the hillsides beside the ring cut back (ringGround.ts) and the cliff by the falls camp, which closes the way to
//    the high ground (fallsHill.ts). So the village is never built without both;
//  - applied as a LATE structure of leg 4, behind `SUMMER_TOWN_ON`, off by default: with the
//    switch off nothing is built and no id moves.
import { box3, type Box3 } from '../../core/math';
import type { Solid, SolidMaterial } from '../../core/contract';
import { Parts } from './kit';
import { HOUSE_GROUPS, townFights } from './summerFights';
import { BROOK_ARCH, brookTop, TOWN_ROAD } from './summerRoad';
import { FALLS_HILL_LAST, FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_LAST, RING_GROUND_ON } from '../ringGround';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import type { JourneyCtx, LegStructures, SolidSpec } from './types';

/** Off: the village as on main. On, it needs both its grounds (`RING_GROUND_ON`, `FALLS_HILL_ON`): the three go on and off together. */
export const SUMMER_TOWN_ON = { on: true };

export type TownGate = 'main' | 'exit';
export const SUMMER_TOWN = {
  /** the gateways that stand SHUT (a plain bar in each): the closed ring the audit tries */
  shut: new Set<TownGate>(),
  thick: 1,
  /** the wall's top (world y): ONE level top, kept at main's original 32.7 m by user decision ("Keep the climbable houses, dont make the walls higher"; Captain b4c76383) */
  top: 32.7,
  /** the back wall: kept at main's original 34.8 m */
  back: { z: 157, top: 34.8 },
  /** how far a tower stands over its wall */
  towerOver: 2.5,
  towerSide: 3.6,
  /** the wall's foot under the lowest ground below it */
  foot: 0.8,
  river: { east: -49.4, west: -38.4, z: 147 },
  /** the wall's rule: nothing he can stand on within `reach` m of the ring is higher than `foothold` (8.2 m under its top) */
  foothold: 24.5,
  /** the way out and the back wall stand this much higher: the ground inside them rises to 25.1 */
  higher: 0.6,
  reach: 40,
  /** the open bank before the bridge, from the trail's last bend (a tree there hid the bridge and the gate) */
  view: { x0: -62, z0: 122, x1: -47, z1: 136 },
  /** the arched timber bridge (World Art draws the same profile): a ramp from x −58 (`foot`) to −52, an arch rising
   *  `crown` to x −40, level (`top`) through the gate to x −33. Nothing he can stand on is higher than y 24.5 */
  bridge: {
    ramp: -58, x0: -52, level: -40, x1: -33, z: 137.5, width: 4, top: 23.9, foot: 22.5, crown: 0.55, thick: 0.45, tread: 0.5, under: 2.4,
    rail: { z: [135.72, 139.28], thick: 0.32, h: 1.22 },
    lamp: { side: 0.44, h: 2.545, x: [-52, -43.5] }, // (x last: game/levelPack.ts, `cols`)
    pier: { thick: 0.88, z0: 135.62, z1: 139.38, x: [-49, -44] },
  },
  main: { x: -38.4, z0: 135.5, z1: 139.5, head: 28.5 },
  exit: { x: -22, z0: 147.6, z1: 151.6, head: 29 },
  /** the barred gates' ids (`Level.barredGates`), FIXED FOR GOOD: a save keeps them. The main gate's bar stands only with the keepers (`gateBar` in summerRoad.ts),
   *  the exit's whenever the village does (`villageExit`, ibid.) */
  gates: { main: 23, exit: 24 },
  /** ground cleared of trunks, rocks and outcrops this far each side of the wall (a rock beside it would be a step up it) */
  clear: 6,
} as const;

/** The cherry trees at the foot of the falls cliff [x, z]: south of the fall, then north of it. Only these
 *  spots were checked as footholds: check any other first. */
export const FALLS_CHERRIES: readonly (readonly [number, number])[] = [[-84, -46], [-86, -52], [-82, -58], [-84, -64], [-86, -70], [-78, -16], [-76, -12], [-78, -8], [-76, -2]];

/** The bridge's walking height at x (World Art draws the same line). */
export function bridgeTop(x: number): number {
  const B = SUMMER_TOWN.bridge;
  if (x <= B.x0) return B.foot + (B.top - B.foot) * Math.max(0, (x - B.ramp) / (B.x0 - B.ramp));
  return x < B.level ? B.top + B.crown * Math.sin((Math.PI * (x - B.x0)) / (B.level - B.x0)) : B.top;
}

/** The ring as wall runs [x0, z0, x1, z1, top] (axis-aligned; the river side steps with the bank). */
export function townRuns(): { key: string; run: [number, number, number, number]; top: number }[] {
  const top = SUMMER_TOWN.top;
  const R = SUMMER_TOWN.river;
  const M = SUMMER_TOWN.main;
  const E = SUMMER_TOWN.exit;
  return [
    { key: 'right-bank', run: [-88, R.z, R.east, R.z], top },
    { key: 'river-corner', run: [M.x, M.z1, M.x, R.z], top },
    { key: 'river-1', run: [M.x, 126, M.x, M.z0], top },
    { key: 'river-1b', run: [M.x, 126, -34.4, 126], top },
    { key: 'river-2', run: [-34.4, 108, -34.4, 126], top },
    { key: 'river-2b', run: [-34.4, 108, -31, 108], top },
    { key: 'river-3', run: [-31, 94, -31, 108], top },
    { key: 'river-3b', run: [-31, 94, -27.6, 94], top },
    { key: 'river-4', run: [-27.6, 84, -27.6, 94], top },
    { key: 'south-west', run: [-27.6, 84, 0, 84], top },
    { key: 'south-east', run: [0, 84, 84, 84], top },
    // (the way out and the back: 0.6 m higher, 8.2 m over the ground inside them, which rises to 25.1 — the Lead's rule)
    { key: 'exit-south', run: [R.west, R.z, E.x, R.z], top: top + SUMMER_TOWN.higher },
    { key: 'exit-north', run: [E.x, E.z1, E.x, SUMMER_TOWN.back.z], top: top + SUMMER_TOWN.higher },
    { key: 'north', run: [E.x, SUMMER_TOWN.back.z, 14, SUMMER_TOWN.back.z], top: SUMMER_TOWN.back.top },
    { key: 'north-end', run: [14, SUMMER_TOWN.back.z, 36, SUMMER_TOWN.back.z], top: SUMMER_TOWN.back.top },
  ];
}

/** A loose boulder on low ground that would be a step over the ring: its top over `SUMMER_TOWN.foothold`, within `reach` of it. */
export function tallBoulder(q: Pick<Solid, 'tag' | 'shape' | 'box'>): boolean {
  const S = SUMMER_TOWN;
  if (q.tag !== 'rock' || q.shape !== 'cylinder' || q.box.max.y <= S.foothold || q.box.min.y > S.foothold) return false;
  // (upriver past the grate and the exit wall, at the big fall: nobody is there who has not come through)
  if ((q.box.min.x + q.box.max.x) / 2 < S.exit.x && (q.box.min.z + q.box.max.z) / 2 > S.river.z) return false;
  const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1);
  return townRuns().some(({ run: [x0, z0, x1, z1] }) => Math.hypot(gap(q.box.min.x, q.box.max.x, Math.min(x0, x1), Math.max(x0, x1)), gap(q.box.min.z, q.box.max.z, Math.min(z0, z1), Math.max(z0, z1))) <= S.reach);
}

/** The towers' centres (corners and gates). */
export const TOWN_TOWERS: { key: string; x: number; z: number; top: number }[] = [
  { key: 'grate-east', x: -51.2, z: 147, top: SUMMER_TOWN.top },
  { key: 'grate-west', x: -38.4, z: 147, top: SUMMER_TOWN.top },
  { key: 'main-south', x: -38.4, z: 133.7, top: SUMMER_TOWN.top },
  { key: 'south-corner', x: -27.6, z: 84, top: SUMMER_TOWN.top },
  { key: 'south-mid', x: 24, z: 84, top: SUMMER_TOWN.top },
  // (the second gate's tower is the north corner's too)
  { key: 'exit-north', x: -22, z: 153.4, top: SUMMER_TOWN.back.top },
];

export function journeySummerTown(ctx: JourneyCtx): LegStructures {
  // (half a village is no village: without its grounds he leaps the wall from the hillsides, or comes down over it from the high ground)
  if (SUMMER_TOWN_ON.on && !(RING_GROUND_ON.on && FALLS_HILL_ON.on)) {
    const off = [RING_GROUND_ON.on ? '' : 'RING_GROUND_ON', FALLS_HILL_ON.on ? '' : 'FALLS_HILL_ON'].filter(Boolean).join(' and ');
    throw new Error(`half a village: SUMMER_TOWN_ON is on, ${off} off; switch all three together`);
  }
  // (and both edits must have RUN: a merge once dropped their calls while the switches stayed on, and the wall stood beside uncut ground)
  if (SUMMER_TOWN_ON.on && !(RING_GROUND_LAST.cells && FALLS_HILL_LAST.cells)) throw new Error('half a village: its ground edits are switched on but have not run (relief.ts: applyRingGround, applyFallsHill)');
  const S = SUMMER_TOWN;
  const P = new Parts(ctx.terrain, 2, HOUSE_GROUPS[0]); // (its groups are the three houses': the drawing sorts roofs by them)
  const g = 590; // one group for the whole ring, so the renderers can treat it as one structure
  const h = S.thick / 2;
  /** the lowest ground under a footprint, every 0.25 m (the wall's foot goes under it: no gap at a dip) */
  const low = (x0: number, z0: number, x1: number, z1: number): number => {
    let m = Infinity;
    const nx = Math.max(1, Math.ceil((x1 - x0) / 0.25));
    const nz = Math.max(1, Math.ceil((z1 - z0) / 0.25));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) m = Math.min(m, P.hf.height(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz));
    return m;
  };
  const slide = (b: Box3, material: SolidMaterial, tag: string, key: string): SolidSpec => {
    const s = P.solid(b, material, { tag, group: g, key });
    s.slideTop = true;
    return s;
  };
  const clearRound = (x0: number, z0: number, x1: number, z1: number, m: number = S.clear) =>
    P.clear(x0 - m, z0 - m, x1 + m, z1 + m, { trees: true, undergrowth: false, zones: true, rocks: true, outcrops: true });

  // ------------------------------------------------------------------------------------------------ the wall
  // Each N-S wall carries its corner squares (±h); every E-W wall trims flush to the face of its neighbor (0 overlap, 0 notch: Captain 53c93c15)
  const trimX0: Record<string, number> = {
    'river-1b': S.main.x + h, 'river-2b': -34.4 + h, 'river-3b': -31 + h, 'south-west': -27.6 + h,
    'south-east': 0, 'exit-south': S.river.west + h, 'north': S.exit.x + h, 'north-end': 14,
  };
  const trimX1: Record<string, number> = {
    'right-bank': S.river.east - h, 'river-1b': -34.4 - h, 'river-2b': -31 - h, 'river-3b': -27.6 - h,
    'south-west': 0, 'north': 14,
  };
  for (const { key, run: [x0, z0, x1, z1], top } of townRuns()) {
    const [a0, b, c0, d] = [Math.min(x0, x1) - h, Math.min(z0, z1) - h, Math.max(x0, x1) + h, Math.max(z0, z1) + h];
    const a = trimX0[key] ?? a0;
    const c = trimX1[key] ?? c0;
    // (a gateway's side ends flush at its opening, not half a wall's thickness into it)
    const b1 = key === 'river-corner' ? S.main.z1 : key === 'exit-north' ? S.exit.z1 : b;
    const d1 = key === 'river-1' ? S.main.z0 : d;
    // (EACH PIECE OF THE WALL IS ONE SOLID THAT SHEDS HIM on top and on its outer face: he cannot run up from outside or grab it.
    //  Inner faces — where he is already inside the village — allow along-runs via `runSide`.)
    const innerFace: Record<string, readonly ('+x' | '-x' | '+z' | '-z')[]> = {
      'river-corner': ['+x'], 'river-1': ['+x'], 'river-2': ['+x'], 'river-3': ['+x'], 'river-4': ['+x'],
      'river-1b': ['+z'], 'river-2b': ['+z'], 'river-3b': ['+z'],
      'south-west': ['+z'], 'south-east': ['+z'],
      'exit-south': ['-z'], 'exit-north': ['+x'], 'north': ['-z'], 'north-end': ['-z'],
    };
    const w = slide(box3(a, low(a, b1, c, d1) - S.foot, b1, c, top, d1), 'stone', 'town-wall', `town-${key}`);
    if (innerFace[key]) Object.assign(w, { runSide: innerFace[key] });
    clearRound(a, b1, c, d1);
  }
  // the exit gate's south jamb: from the wall along z 147 up to the opening
  slide(box3(S.exit.x - h, low(S.exit.x - h, S.river.z, S.exit.x + h, S.exit.z0) - S.foot, S.river.z + h, S.exit.x + h, S.top + S.higher, S.exit.z0), 'stone', 'town-wall', 'town-exit-south-jamb');

  // ------------------------------------------------------------------------------------------------ the grate
  // ONE slab from under the river's bed to the wall's top (its bars and arch are drawing): nobody swims, dives, jumps or
  // Phases through a single solid; trimmed flush at R.west - h against river-corner so no faces overlap
  {
    const R = S.river;
    slide(box3(R.east - h, low(R.east - h, R.z - h, R.west - h, R.z + h) - S.foot, R.z - h, R.west - h, S.top, R.z + h), 'stone', 'town-grate', 'town-grate');
  }

  // ------------------------------------------------------------------------------------------------ the towers
  // (three slabs side by side, so each cap keeps the slide-off rule's 1.5 m; sheer from the ground to over the wall)
  for (const t of TOWN_TOWERS) {
    const r = S.towerSide / 2;
    const w = S.towerSide / 3;
    const y0 = low(t.x - r, t.z - r, t.x + r, t.z + r) - S.foot;
    for (let k = 0; k < 3; k++) slide(box3(t.x - r + w * k, y0, t.z - r, t.x - r + w * (k + 1), t.top + S.towerOver, t.z + r), 'stone', 'town-tower', `town-tower-${t.key}-${k}`);
    clearRound(t.x - r, t.z - r, t.x + r, t.z + r);
  }

  // ------------------------------------------------------------------------------------------------ the bridge
  // THE ARCHED TIMBER BRIDGE: a ramp up from the bank, a low arch, level through the main
  // gate. Walked on low treads under the drawn curve; only the treads can be stood on, all of them at least 8.2 m under the
  // wall's top. Its railings, lantern posts and piers are slide-off: nothing on it is a step, a grab or a kick
  {
    const B = S.bridge;
    const z0 = B.z - B.width / 2;
    const z1 = B.z + B.width / 2;
    const deck = (xa: number, xb: number, top: number, key: string) => {
      // (the ramp stands on the bank; the arch and the level stretch are a deck over the water)
      const bottom = xb <= B.x0 ? low(xa, z0, xb, z1) - 0.4 : top - B.thick;
      P.solid(box3(xa, bottom, z0, xb, top, z1), 'wood', { tag: 'town-bridge-deck', group: g + 1, key });
    };
    const n = (x0: number, x1: number) => Math.round((x1 - x0) / B.tread);
    for (let k = 0; k < n(B.ramp, B.level); k++) {
      const xa = B.ramp + k * B.tread;
      deck(xa, xa + B.tread, bridgeTop(xa + B.tread / 2), `town-bridge-tread-${k}`);
    }
    deck(B.level, B.x1, B.top, 'town-bridge-level');
    // steps down inside the gate, each no higher than the walker's step
    let top = B.top;
    for (let k = 0, at: number = B.x1; k < 10 && top - P.range(at, z0, at + 1, z1).min > 0.35; k++, at += 0.9) {
      top -= 0.32;
      P.solid(box3(at, low(at, z0, at + 0.9, z1) - 0.4, z0, at + 0.9, top, z1), 'wood', { tag: 'bridge-step', key: `town-bridge-step-in-${k}` });
    }
    // the railings, following the arch in short pieces, and a lantern post at each end of both
    for (const [i, z] of B.rail.z.entries()) {
      const r = B.rail.thick / 2;
      for (let k = 0; k < n(B.x0, B.level) / 2; k++) {
        const xa = B.x0 + k * B.tread * 2;
        const xb = xa + B.tread * 2;
        slide(box3(xa, Math.min(bridgeTop(xa), bridgeTop(xb)) - 0.3, z - r, xb, Math.max(bridgeTop(xa), bridgeTop(xb)) + B.rail.h, z + r), 'wood', 'town-bridge-rail', `town-bridge-rail-${i}-${k}`);
      }
      const q = B.lamp.side / 2;
      for (const [j, x] of B.lamp.x.entries()) slide(box3(x - q, bridgeTop(x) - 0.3, z - q, x + q, bridgeTop(x) + B.lamp.h, z + q), 'wood', 'town-bridge-lamp', `town-bridge-lamp-${i}-${j}`);
    }
    // the piers, from the river's bed to the deck's underside (the third is the main gate's own sill)
    for (const [i, x] of B.pier.x.entries()) {
      const r = B.pier.thick / 2;
      Object.assign(slide(box3(x - r, low(x - r, B.pier.z0, x + r, B.pier.z1) - S.foot, B.pier.z0, x + r, bridgeTop(x) - B.thick, B.pier.z1), 'wood', 'town-bridge-pier', `town-bridge-pier-${i}`), { runSide: true });
    }
    // THE ABUTMENTS: stone under the deck wherever less than `under` m are left between it and the bank, at the arch's outer foot and from the gate's sill to the
    // steps inside. A player who ran in under there had no room to stand, and the push that freed him put him out on the far side of the wall
    // (from (-35.5, 21.8, 135.5) to (-40.4, 21.7) in one step, the gate shut)
    const abutment = (xa: number, xb: number, top: number, key: string) => slide(box3(xa, low(xa, z0, xb, z1) - S.foot, z0, xb, top, z1), 'stone', 'town-wall', key);
    const room = (xa: number, xb: number, top: number) => top - P.range(xa, z0, xb, z1).max;
    for (let k = 0; k < n(B.x0, B.pier.x[0] - B.pier.thick / 2); k++) {
      const xa = B.x0 + k * B.tread;
      const top = bridgeTop(xa + B.tread / 2) - B.thick;
      if (room(xa, xa + B.tread, top) < B.under) abutment(xa, xa + B.tread, top, `town-bridge-abutment-out-${k}`);
    }
    // (inside it is closed over its whole length: the sill's inner face is where the room begins to run out)
    const from = S.main.x + h;
    for (let k = 0; B.under > 0 && k < 4; k++) abutment(from + ((B.x1 - from) * k) / 4, from + ((B.x1 - from) * (k + 1)) / 4, B.top - B.thick, `town-bridge-abutment-in-${k}`);
    P.clear(B.ramp - 3, z0 - 2, B.x1 + 5, z1 + 2, { trees: true, undergrowth: true, zones: true, rocks: true });
    // the first sight of the bridge and the gate, as he comes round the last bend: no tree on the bank in front of them
    P.clear(S.view.x0, S.view.z0, S.view.x1, S.view.z1, { trees: true, undergrowth: false, zones: false });
  }

  // ------------------------------------------------------------------------------------------------ the gateways
  {
    const M = S.main;
    const E = S.exit;
    // the sill under the bridge's deck, down through the river's bed: no way in under the main gate
    // (30 cm out under the bridge: the bridge's third pier is part of it, with no slot between)
    slide(box3(M.x - h - 0.3, low(M.x - h - 0.3, M.z0, M.x + h, M.z1) - S.foot, M.z0, M.x + h, S.bridge.top - S.bridge.thick, M.z1), 'stone', 'town-wall', 'town-main-sill');
    slide(box3(M.x - h, M.head, M.z0, M.x + h, S.top, M.z1), 'stone', 'town-gate-head', 'town-main-head');
    slide(box3(E.x - h, E.head, E.z0, E.x + h, S.top + S.higher, E.z1), 'stone', 'town-gate-head', 'town-exit-head');
    if (S.shut.has('main')) slide(box3(M.x - 0.25, S.bridge.top, M.z0, M.x + 0.25, M.head, M.z1), 'wood', 'town-gate-bar', 'town-main-bar');
    if (S.shut.has('exit')) slide(box3(E.x - 0.25, low(E.x - 0.25, E.z0, E.x + 0.25, E.z1) - 0.2, E.z0, E.x + 0.25, E.head, E.z1), 'wood', 'town-gate-bar', 'town-exit-bar');
  }
  // ------------------------------------------------------------------------------------------------ the road (summerRoad.ts)
  // its bed clear of trees, bushes and boulders, and the stone bridge that takes it over the brook inside the main gate
  for (const [x, z] of TOWN_ROAD) {
    P.clear(x - 2.6, z - 2.6, x + 2.6, z + 2.6, { trees: true, undergrowth: true, zones: false });
    P.clear(x - 3.4, z - 3.4, x + 3.4, z + 3.4, { trees: false, undergrowth: false, zones: false, rocks: true });
  }
  {
    const Q = BROOK_ARCH;
    const [z0, z1] = Q.z;
    const [x0, x1] = [Q.x - Q.width / 2, Q.x + Q.width / 2];
    const [h0, h1] = [P.hf.height(Q.x, z0), P.hf.height(Q.x, z1)];
    const tread = (z1 - z0) / Q.treads;
    const at = (z: number) => brookTop(h0, h1, (z - z0) / (z1 - z0));
    const put = (b: Box3, tag: string, key: string, slide: boolean) => { const q = P.solid(b, 'stone', { tag, key }); if (slide) q.slideTop = true; };
    for (let k = 0; k < Q.treads; k++) {
      const z = z0 + k * tread;
      // (the first and the last lie exactly level with the ground; each goes down through the bed: no hollow to be caught in)
      put(box3(x0, P.range(x0, z, x1, z + tread).min - 0.4, z, x1, brookTop(h0, h1, k / (Q.treads - 1)), z + tread), 'brook-arch-deck', `brook-arch-tread-${k}`, false);
    }
    for (const [i, side] of [-1, 1].entries()) {
      const face = side < 0 ? x0 : x1;
      const span = (w: number): [number, number] => (side < 0 ? [face - w, face] : [face, face + w]);
      const [a0, a1] = span(Q.parapet.thick);
      for (let z: number = z0, k = 0; z < z1 - 1e-6; z += Q.parapet.piece, k++) {
        const zb = Math.min(z + Q.parapet.piece, z1);
        put(box3(a0, P.range(a0, z, a1, zb).min - 0.4, z, a1, Math.max(at(z), at(zb)) + Q.parapet.h, zb), 'brook-arch-rail', `brook-arch-rail-${i}-${k}`, true);
      }
      const [b0, b1] = span(Q.post.side);
      for (const [j, z] of [z0, z1 - Q.post.side].entries()) put(box3(b0, P.range(b0, z, b1, z + Q.post.side).min - 0.4, z, b1, at(j ? z1 : z0) + Q.post.h, z + Q.post.side), 'brook-arch-post', `brook-arch-post-${i}-${j}`, true); // (their outer faces at the bridge's ends)
    }
    P.clear(x0 - 1.8, z0 - 2.5, x1 + 1.8, z1 + 2.5, { trees: true, undergrowth: true, zones: false, rocks: true });
  }

  townFights(P);

  // ------------------------------------------------------------------------------------------------ boulders beside the ring
  // A boulder is standing ground: one whose top is over `foothold` within `reach` of the ring is a step onto or over its wall
  // (on some seeds the scatter leaves one south of the south wall). Those go; every lower one stays
  for (const q of ctx.ground.solids) {
    if (!tallBoulder(q)) continue;
    const x = (q.box.min.x + q.box.max.x) / 2;
    const z = (q.box.min.z + q.box.max.z) / 2;
    P.clear(x - 0.05, z - 0.05, x + 0.05, z + 0.05, { trees: false, undergrowth: false, zones: false, rocks: true });
  }

  // ------------------------------------------------------------------------------------------------ cherries at the falls cliff
  // The hillside's new cliff looked bare where the blossom slope was: a few ordinary cherry trees along its foot,
  // on spots checked as footholds on all 12 seeds. (The village is never built without that cliff.) None beside a standing trunk
  {
    const trunks = ctx.ground.solids.filter((q) => q.tag === 'trunk').map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 }));
    for (const [k, [x, z]] of FALLS_CHERRIES.entries()) {
      if (trunks.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
      const seed = 5901 + k * 37;
      const scale = 1.05 + 0.07 * ((k * 5) % 4);
      const y = P.range(x - 0.2, z - 0.2, x + 0.2, z + 0.2).min;
      const r = trunkBaseRadius('blossom', scale, seed)!;
      P.decor('blossom', x, z, { y, scale, seed, yaw: k * 1.7 });
      P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder', key: `falls-cherry-${k}` });
    }
  }

  return P.out;
}
