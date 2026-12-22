// THE JOURNEY, LEG 3 — the Ronin's country (the lead's approved plan PLAN-leg3.md + rulings, 2026-12-19): the thousand
// gates (a torii tunnel), the gate clearing (the first phantom), the side stream's plank bridge and stones, the waystation
// (tea house, storehouse, two cottages, a well, the entry torii, a kitchen garden; the village shrine before the torii),
// the switchbacks (cues on the two runnable slabs, the landing's ambush, a rail on its downhill edge), the LESSON slot and
// THE SLOT GORGE (the first required wall run: two faces 3.2 m apart over a 36 m dry pit), the resume shrine at the
// gorge's far deck, the shrine stairs down to A3's gate. Frame: +Y up, −X is EAST.
import type { Level, TerrainData } from '../../core/contract';
import { box3, Rng, yawOf, type Box3, type Vec3 } from '../../core/math';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { TREE } from '../metrics';
import { PhysicsWorld } from '../../core/physics';
import { TORII, toriiScale } from '../ascent/kit';
import { LEG3_SLOT, slotFaces } from '../relief';
import { SHRINE, VISION } from '../shrines';
import { Parts, fallenSpan } from './kit';
import { crossingDeck, feet, fightGround, fence, shrine, torii } from './leg2';
import type { JourneyCtx, LegStructures } from './types';

type XZ = [number, number];
export const LEG3_ROAD_IDS = ['thousand-gates', 'stream-bridge', 'waystation-road', 'switchback-1', 'hairpin-1', 'switchback-2', 'hairpin-2', 'switchback-3', 'ravine', 'far-deck', 'terrace-stairs', 'shrine-stairs'];

/** THE SLOT GORGE — the terrain coder's constants (`LEG3_SLOT`, `slotFaces()`, rn/terrain eef0f96): the ENTRY face
 *  (x 15.6…16.8, runnable side 15.6) runs the whole slot from the run-in's start; the second face (x 11.2…12.4, runnable
 *  side 12.4) from past the way back's opening; tops 63, down to the deep pit − 0.5; both end 1 m past the far lip. */
const SLOT = LEG3_SLOT;
export const LEG3_GORGE = {
  faces: slotFaces(),
  entryFace: 'east' as const,
  entryDeck: { z0: SLOT.deck.z0, z1: SLOT.deck.lip, y: SLOT.deck.y },
  pit: { z0: SLOT.pit.z0, z1: SLOT.pit.z1, floor: SLOT.pit.deepY },
  farDeck: { z0: SLOT.far.lip, z1: SLOT.far.z1, y: SLOT.far.y },
  /** the kick points' cues (the kit kicks 0.95 s into each run; alternating, the first run on the ENTRY face) */
  cues: [{ face: 'east', z: 433 }, { face: 'east', z: 444 }, { face: 'west', z: 456 }, { face: 'east', z: 467 }] as { face: 'east' | 'west'; z: number }[],
} as const;
/** THE LESSON (optional, before the gorge; the terrain's `LEG3_SLOT.lesson`, rn/terrain 47bfc0e): a dry dip 2 m deep on
 *  the top switchback's north side, two faces 3.2 m apart over it (south box z 430.5…431.7, north box 434.9…436.1, x 21…32,
 *  tops 54.9). Run WEST (the road's own direction): in from the east bench, along the north face over the dip, ONE kick
 *  across to the south face, off its west end onto the bench beside the road into the gorge's entry deck. The faces stop
 *  at x 21: further west they would stand beside the gorge's entry face. A miss drops 2 m and walks out by the ramp east. */
const LS = LEG3_SLOT.lesson;
export const LEG3_LESSON = { x0: 21, x1: 32, south: LS.z0 - 0.3, north: LS.z1 - 1.1, thick: 1.2, top: LS.bench.y + 3.9, deck: LS.bench.y, kickX: 26.5, landX: 19.8, dip: { x0: LS.x0, x1: LS.x1, z0: LS.z0, z1: LS.z1, floor: LS.floor } } as const;

export const LEG3 = {
  groupBase: 230,
  clearing: { x0: 20, z0: 304, x1: 34, z1: 318 },
  /** gates every 1.6 m along the path, World Art's torii at scale 1 (posts ±2.09, Ø 0.46, 4.76 m) */
  gate: { every: 1.6, scale: 1, lanternEvery: 8 },
  /** THE GATES' WOOD (the user, via the captain, 2026-12-21: "for the thousand gates, I want more trees and foliage surrounding
   *  that area" — the tunnel should read as cut through a forest): maples close in (their crowns over the gates), pines behind,
   *  shrubs, scrub, ferns and mossy stones under them; a jittered grid `cell` m on both sides of the gates' line, from its start
   *  at the Empress's back gate to the clearing. Distances from the gates' centre line (m). */
  wood: {
    cell: 2.8,
    maple: { d: [5, 18] as [number, number], scale: [1.1, 1.6] as [number, number] },
    pine: { d: [12, 28] as [number, number], scale: [0.9, 1.3] as [number, number] },
    /** the understory: shrubs ('grass' tag 'bush'), autumn scrub ('maple' tag 'shrub'), ferns ('grass' tag 'fern'), mossy stones */
    under: { d: [3.4, 16] as [number, number], cell: 1.8 },
    /** tall autumn scrub (decor 'maple' tag 'shrub', no collider) where a tree is refused by the perch or slope rule */
    scrub: [1.0, 1.4] as [number, number],
    /** kept clear: the slope a trunk stands on (°), water (m), the seals (the Empress's back gate), every stop's pad and annex
     *  (her court and pavilion), the clearing, K1's ambusher */
    slope: 35,
    stop: 8,
    water: 3,
    seal: 6,
    clearing: 4,
    k1: 12,
  },
  shrines: {
    village: { name: 'Waystation shrine', x: 43.5, z: 361, toward: [46, 364] as XZ },
    /** the leg's resume shrine at the gorge's far deck, beside it off the landing line (the lead's ruling) */
    gorge: { name: 'Gorge shrine', x: 15, z: 478, toward: [30, 477] as XZ },
  },
  waystation: { y: 43.5 },
  K1: [27, 311] as XZ,
  K2: [50, 386] as XZ,
  /** K3 (the lead's rulings on the enemies coder's measure): THE TWO HIDDEN BLADES ALONE (ids 2105 / 2106, group 232 kept).
   *  The phantom LEFT K3 — a lone sentry beside hairpin 1 (`sentry`, its fight square `sentryGround`; id 2107, group 233).
   *  The archer (2104) LEFT K3 and the leg: no post on its deck is blind to the landing, flat, clear of the perch rule AND out
   *  of the slot gorge's wall-run chain, and no flat spot on leg 3 is the highest ground within 15 m (the perch rule) for a
   *  fair lone archer — removed, its id left unused (the lead: kill count − 1). */
  K3: { ground: [36, 414.1] as XZ, at: [36, 414] as XZ, radius: 3, hides: [[40, 430.5], [48, 430.5]] as XZ[], ids: [2105, 2106], sentry: [-3, 401.5] as XZ, sentryGround: [-7, 401] as XZ, sentryId: 2107 },
  /** the landing's downhill STONE KERB (the lead: 0.6 m, above the step height, so a knockback stops; the full length of the
   *  fight ground's downhill edge; World Art: stone 'kerb' — masonry joints, a 7 cm coping) */
  kerb: { x0: 30, x1: 42, z: 408.05, thick: 0.3, h: 0.6 },
  slabs: [
    { name: 'the lower slab', x0: 24, x1: 44, z: 406.3, from: 'switchback-1', to: 'switchback-2' },
    { name: 'the upper slab', x0: 26, x1: 46, z: 420.3, from: 'switchback-2', to: 'switchback-3' },
  ],
} as const;

export function journeyLeg3(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 3, LEG3.groupBase);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const path = (id: string) => ctx.layout.paths.find((p) => p.id === id);
  const pts = (id: string): Vec3[] => (path(id)?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  // the walked line: the layout's road (the entry deck, across the slot to the far deck, the terrace stairs, the shrine stairs)
  const road: Vec3[] = [];
  for (const id of LEG3_ROAD_IDS) for (const v of pts(id)) if (!road.length || Math.hypot(road[road.length - 1].x - v.x, road[road.length - 1].z - v.z) > 0.05) road.push(v);
  P.out.checks.road = road;
  P.out.checks.roadWidth = 3.6;
  const gi = ctx.info.grid;
  const containAt = (x: number, z: number) => ctx.info.containD[Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)))];
  const sealTop = (x: number, z: number) => ctx.seals.reduce((m, b) => (Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) < 60 ? Math.max(m, b.max.y) : m), -Infinity);

  // the far-side allowance (the terrain coder's rule, 2026-12-19): a post top beyond A2's line is safe when it stands ≥ 40.0
  // = the near side's highest launch within reach (32.5: A2's margin 9.04 under the line's 41.5) + the lip reach 6.7 +
  // 0.8 — the gates then start where the walk's floor reaches 35.3 (≈ z 277); my closure (the validator) is the judge
  const a2 = ctx.layout.stops.find((q) => q.id === 'A2' && q.pad);
  if (a2?.pad) P.out.checks.farSide = [{ pad: { ...a2.pad }, floor: 32.5, above: 6.7 + 0.8 }];
  // ------------------------------------------------------------------------------------- the thousand gates
  // a torii every 1.6 m along the path (World Art: one 'torii' decor tagged 'tunnel' per gate, one 'torii-post' cylinder
  // per post); none in the clearing; none where a post top would be a standable surface within 30 m of a line whose top
  // is < 8.2 m over it (a post top counts as standable); lanterns on the verges every 8 m
  {
    // the gates' path and, past the clearing, on along the road to the stream crossing and beyond it to the waystation
    // (the lead: more than the first 22 — as many as the budgets take; no gate within 3.5 m of the water or on the deck)
    const G = [...pts('thousand-gates'), ...pts('stream-bridge').slice(1)];
    const nearWater = (x: number, z: number) => [[0, 0], [3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5], [2.5, 2.5], [-2.5, 2.5], [2.5, -2.5], [-2.5, -2.5]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
    const C = LEG3.clearing;
    let s = 0;
    let gates = 0;
    let lastLantern = -Infinity;
    for (let k = 0; k + 1 < G.length; k++) {
      const a = G[k];
      const b = G[k + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z });
      for (; s <= L; s += LEG3.gate.every) {
        const x = a.x + ((b.x - a.x) * s) / L;
        const z = a.z + ((b.z - a.z) * s) / L;
        if (x > C.x0 - 1 && x < C.x1 + 1 && z > C.z0 - 1 && z < C.z1 + 1) continue;
        if (nearWater(x, z)) continue;
        const sc = LEG3.gate.scale;
        const postTop = th(x, z) + TORII.postH * sc;
        const farOk = (P.out.checks.farSide ?? []).some((f) => !(x > f.pad.x0 - 2 - 2.5 && x < f.pad.x1 + 2 + 2.5 && z > f.pad.z0 - 2 - 2.5 && z < f.pad.z1 + 2 + 2.5) && postTop - 0.2 >= f.floor + f.above);
        if (containAt(x, z) <= 30 + 3 && sealTop(x, z) - postTop < 8.2 + 0.3 && !farOk) continue;
        P.decor('torii', x, z, { yaw, scale: sc, tag: 'tunnel' });
        const cx = Math.cos(yaw);
        const cz = -Math.sin(yaw);
        for (const side of [-1, 1]) {
          const px = x + cx * side * TORII.postX * sc;
          const pz = z + cz * side * TORII.postX * sc;
          const r = (TORII.postD * sc) / 2;
          const g = P.range(px - r, pz - r, px + r, pz + r);
          P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TORII.postH * sc, pz + r), 'wood', { tag: 'torii-post', shape: 'cylinder' });
        }
        gates++;
        const here = k * 1000 + s;
        if (here - lastLantern >= LEG3.gate.lanternEvery || lastLantern === -Infinity) {
          const side = gates % 2 ? 1 : -1;
          P.decor('stoneLantern', x + cx * side * 3.0, z + cz * side * 3.0, { yaw });
          lastLantern = here;
        }
      }
      s -= L;
      P.clear(Math.min(a.x, b.x) - 3, Math.min(a.z, b.z) - 3, Math.max(a.x, b.x) + 3, Math.max(a.z, b.z) + 3, { trees: true, undergrowth: false, zones: false });
    }
    // THE PATH CENTRED ON THE PALACE's BACK GATE (the user: "this path could still use a bit of centering to the gate"):
    // the drawn paving and its earth bed run ON THE GATE's CENTRE LINE through the depth of the gate and its wings (z 249.9 …
    // 254.5; the opening is seal 2's box, x −7.573 … −1.794 today), with a curved lead-in from her door and a curved lead-out
    // to the road, each meeting the straight along it. ONLY THE DRAWN LINE MOVES: the route (the layout's thousand-gates,
    // which the terrain grades along), the torii and the lanterns keep the route's points; each point's height is the
    // route's own at that z (no grade change).
    const centred = gatePathCentred(pts('thousand-gates'), ctx.seals);
    P.out.paths.push({ id: 'thousand-gates-paving', points: [...centred, ...pts('stream-bridge').slice(1)], width: 2.6, surface: 'stone', main: true });
    // (the earth bed under it, the same line: the assembly draws the route's own 'thousand-gates' only where no leg supplies it)
    P.out.paths.push({ id: 'thousand-gates', points: centred, width: path('thousand-gates')!.width, surface: 'earth', main: true });
  }
  // K1: THE FIRST PHANTOM, alone in the clearing, facing the gates (seen through them from 20–30 m)
  fightGround(P, 'K1', LEG3.K1);
  P.out.squads.push({ key: 'K1', members: [{ kind: 'ninja', class: 'phantom', pos: feet(th, LEG3.K1[0], LEG3.K1[1]), yaw: Math.PI }] });

  // ------------------------------------------------------------------------------------------- the crossing
  // THE STREAM DECK KEEPS WITH THE ROAD (the user: "I would rather the bridge keep with the path, rather than straightening
  // the path to meet the bridge"): one plank deck along the road's own heading across the stream (`streamDeck`); here, its
  // middle slice — where the axis-aligned deck was, so no solid id moves — and the deck's record (the validator's oriented
  // bridge, the boards path World Art draws it from); its other slices are applied at the end of the build (`journeyStreamDeck`)
  const SD = STREAM_DECK_ON.on ? streamDeck(pts('stream-bridge'), phys, P.hf) : null;
  if (SD) {
    STREAM_DECK_OF.set(ctx.terrain, SD);
    // (OFF: on the 2 m terrain grid the grading moves the stepping stones' line and 21 vertices up to 2.7 m outside the deck,
    // slows a run onto the near end, and still leaves a wet vertex's cell under a bearing — the captain's to rule; the
    // terrain coder's to do on a finer edit)
    if (STREAM_DECK_GRADE.on) gradeDeckBearings(ctx.terrain, SD, phys);
    const m = SD.bands[SD.mid];
    const ab = SD.aabb;
    P.clear(ab.min.x - 1, ab.min.z - 1, ab.max.x + 1, ab.max.z + 1, { undergrowth: true, trees: true, zones: true });
    P.solid(m, 'wood', { tag: 'bridge-slice', key: 'stream-bridge' });
    P.out.checks.bridges.push({ name: 'stream-bridge', box: ab, axis: 'z', oriented: { cx: SD.cx, cz: SD.cz, yaw: SD.yaw, length: SD.length, width: SD.width, tops: SD.tops } });
    // (the boards path World Art draws the deck from: its two ends' centres, each at ITS end's top)
    P.out.paths.push({ id: 'stream-bridge', points: SD.ends.map((q, i) => ({ x: q.x, y: SD.tops[i], z: q.z })), width: SD.width, surface: 'boards', main: true });
  } else crossingDeck(P, phys, 'stream-bridge', pts('stream-bridge'), 3);
  {
    // stepping stones 4 m downstream (the stream runs west, +x): a line along z at the bridge's x + 4
    const deck = P.out.checks.bridges.find((b) => b.name === 'stream-bridge');
    const x = SD ? SD.stones.x : deck ? (deck.box.min.x + deck.box.max.x) / 2 + 4 + (deck.box.max.x - deck.box.min.x) / 2 : 40;
    const z0 = SD ? SD.stones.z0 : deck ? deck.box.min.z : 336;
    const z1 = SD ? SD.stones.z1 : deck ? deck.box.max.z : 346;
    const spots: { z: number; wet: boolean }[] = [];
    for (let z = z0 - 3; z <= z1 + 3; z += 1.5) spots.push({ z, wet: !!phys.waterAt(x, z) });
    const first = spots.findIndex((q) => q.wet);
    const last = spots.map((q) => q.wet).lastIndexOf(true);
    const boxes = [];
    if (first >= 0) {
      const surf = Math.max(...spots.filter((q) => q.wet).map((q) => phys.waterAt(x, q.z)!.surfaceY));
      for (let k = Math.max(0, first - 1); k <= Math.min(spots.length - 1, last + 1); k++) {
        const z = spots[k].z;
        const g = P.range(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
        boxes.push(P.solid(box3(x - 0.6, g.min - 0.4, z - 0.6, x + 0.6, Math.max(surf + 0.25, g.max + 0.15), z + 0.6), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `stream-stone-${k}` }).box);
      }
    }
    P.out.checks.stones.push({ name: 'the stream stones', boxes });
  }

  // ----------------------------------------------------------------------------------------- the waystation
  P.house('tea house', 'teahouse', 38, 377, 12, 8, 3.7, '+x');
  P.house('storehouse', 'storehouse', 38, 390.5, 7, 6, 4.2, '+x');
  // (the cottages keep the river fall's two sight corridors clear — the lead's ruling af554602, the terrain coder's views:
  // from the road's eye (52, 368) the wedge to the sheet crosses the shelf's south-east (z ≈ 368 + 0.99…1.44 (x − 52)); from
  // (62, 386) it leaves the shelf at once: cottage A in the corner below the first wedge, cottage B the shelf's south-west)
  P.house('cottage A', 'farm-thatch', 59, 368.7, 6, 5, 3.65, '-x');
  P.house('cottage B', 'farm-tile', 32.6, 369.3, 5, 6, 3.65, '+x');
  P.out.checks.roofLines.push({ name: "the tea house's roof line", houses: ['tea house', 'storehouse'], archerOn: 'storehouse' });
  P.solid(box3(43.15, LEG3.waystation.y - 0.3, 371.15, 44.85, LEG3.waystation.y + 2.55, 372.85), 'stone', { tag: 'well', key: 'well' });
  torii(P, 46.5, 366, yawOf({ x: 3, y: 0, z: 8 }), toriiScale(3.6));
  // the kitchen garden behind the tea house: tall-grass rows, a low fence on its south edge
  {
    const r = { x0: 35, z0: 366, x1: 41, z1: 370.2 };
    const g = P.range(r.x0, r.z0, r.x1, r.z1);
    P.out.zones.push({ kind: 'grass', box: box3(r.x0, g.min - 0.05, r.z0, r.x1, g.max + 1.2, r.z1), tag: 'garden' });
    for (let x = r.x0 + 0.7; x < r.x1; x += 1.4) for (let z = r.z0 + 0.7; z < r.z1; z += 1.4) P.decor('grass', x, z, { scale: 1.4, tag: 'tall' });
    fence(P, 35, 365.6, 41, 365.77, 0.9);
  }
  // (the two by the tea house stand on the ground just east of its porch — not on its boards (the captain's review: their
  // feet were buried 0.28 m in the walkway and the player walked through them) — each with a stone column the size drawn,
  // ≥ 0.85 m off the well and ≥ 0.7 m short of K2's fight square)
  for (const [x, z] of [[44.4, 374.0], [44.4, 379.0]] as XZ[]) {
    const gy = th(x, z);
    P.decor('stoneLantern', x, z, { y: gy, tag: 'village-lamp' });
    P.solid(box3(x - 0.37, gy - 0.3, z - 0.37, x + 0.37, gy + 2.2, z + 0.37), 'stone', { tag: 'lantern', shape: 'cylinder' });
  }
  P.decor('stoneLantern', 51.4, 367.2, { tag: 'village-lamp' }); // (standing at grade: the hanging lantern model has no post or bracket — the captain's review)
  P.decor('campfire', 42.8, 395.2, { scale: 0.9 });
  shrine(P, th, LEG3.shrines.village);
  // K2: the archer on the storehouse ridge (the roof line's payoff), a patrol at the shelf's north end, one resting by a
  // fire — all ≥ 30 m from the Waystation shrine
  {
    const ridge = P.ridge(P.out.checks.buildings.find((b) => b.name === 'storehouse')!);
    fightGround(P, 'K2', LEG3.K2);
    P.out.squads.push({
      key: 'K2',
      members: [
        { kind: 'ninja', class: 'archer', pos: { x: ridge.x, y: ridge.y, z: ridge.z }, yaw: yawOf({ x: 52 - ridge.x, y: 0, z: 392 - ridge.z }), watch: [feet(th, 49, 372), feet(th, 58, 392)] },
        { kind: 'ninja', class: 'blade', pos: feet(th, 50, 392), yaw: Math.PI / 2, patrol: [feet(th, 50, 392), feet(th, 58, 393)] },
        { kind: 'ninja', class: 'blade', pos: feet(th, 44, 394.5), yaw: yawOf({ x: -1.2, y: 0, z: 0.7 }), rest: 'sit' },
      ],
    });
  }

  // ------------------------------------------------------------------------------------------ the switchbacks
  // the cues on both runnable slabs (an optional climber's shortcut each), the landing's rail, K3
  for (const sl of LEG3.slabs) {
    const zf = sl.z - 0.05;
    for (const x of [sl.x0 + 3, (sl.x0 + sl.x1) / 2, sl.x1 - 3]) P.decor('routeMarker', x, zf, { y: th(x, sl.z - 1.5) + 0.6, yaw: Math.PI, tag: 'banner' });
    const fromY = th(sl.x0 + 1, sl.z - 2);
    const toY = th(sl.x1 - 1, sl.z + 4);
    P.out.routes.push({ kind: 'shortcut', start: { x: sl.x0 - 1, y: fromY, z: sl.z - 1.5 }, end: { x: sl.x1 - 1, y: toY, z: sl.z + 4 }, moves: [{ move: 'wallRun', at: { x: sl.x1 - 1, y: toY, z: sl.z + 4 } }], par: 3 });
  }
  {
    const K = LEG3.kerb;
    const g = P.range(K.x0, K.z, K.x1, K.z + K.thick);
    P.solid(box3(K.x0, g.min - 0.13, K.z, K.x1, g.max + K.h, K.z + K.thick), 'stone', { tag: 'kerb', key: 'landing-kerb' });
  }
  {
    const K = LEG3.K3;
    fightGround(P, 'K3', K.ground, true);
    const at = feet(th, K.at[0], K.at[1]);
    for (const [x, z] of K.hides) {
      const g = P.range(x - 1.5, z - 1.5, x + 1.5, z + 1.5);
      P.out.zones.push({ kind: 'grass', box: box3(x - 1.5, g.min - 0.05, z - 1.5, x + 1.5, g.max + 1.2, z + 1.5), tag: 'ambush-grass' });
      for (const [dx, dz] of [[-0.8, -0.6], [0.7, -0.5], [0, 0.8]]) P.decor('grass', x + dx, z + dz, { scale: 1.5, tag: 'tall' });
    }
    P.out.squads.push({
      key: 'K3',
      members: [
        ...K.hides.map(([x, z], i) => ({ id: K.ids[i], kind: 'ninja' as const, class: 'blade' as const, pos: feet(th, x, z), yaw: Math.PI, ambush: { at, radius: K.radius } })),
      ],
    });
    // K3's PHANTOM, RE-POSTED (id 2107 kept, explicit; its own group, 233, the next — no later leg-3 group): a lone
    // sentry beside hairpin 1 (its fight square on the flat ground west of the bend, ≤ 10°), ≥ 44 m from every other post and
    // from K3's trigger, ≥ 35 m from every shrine, off the gorge's parkour corridor, facing the hairpin it watches
    fightGround(P, 'K3s', LEG3.K3.sentryGround);
    P.out.squads.push({ key: 'K3s', members: [{ id: K.sentryId, kind: 'ninja', class: 'phantom', pos: feet(th, K.sentry[0], K.sentry[1]), yaw: yawOf({ x: 6 - K.sentry[0], y: 0, z: 406 - K.sentry[1] }) }] });
  }

  // ------------------------------------------------------------------------------------ the lesson and the gorge
  {
    const Ls = LEG3_LESSON;
    const dipCut = th((Ls.dip.x0 + Ls.dip.x1) / 2, (Ls.dip.z0 + Ls.dip.z1) / 2) <= Ls.deck - 1.5;
    if (dipCut) {
      for (const [name, z0, z1] of [['lesson-south', Ls.south - Ls.thick, Ls.south], ['lesson-north', Ls.north, Ls.north + Ls.thick]] as [string, number, number][]) {
        const g = P.range(Ls.x0, z0, Ls.x1, z1);
        P.solid(box3(Ls.x0, g.min - 0.6, z0, Ls.x1, Ls.top, z1), 'rock', { tag: 'run-rock', key: name });
      }
      // NO ROCK IN THE LESSON's SLOT (the finished level, seed 2: an outcrop the assembly's rock pass set at the north
      // face's foot, 0.45 m into the run line, ended the run over the dip — 0 / 5): the dip and both faces' footprints
      P.clear(Ls.x0 - 0.5, Ls.south - Ls.thick - 0.5, Ls.x1 + 0.5, Ls.north + Ls.thick + 0.5, { trees: false, undergrowth: false, zones: false, rocks: true, outcrops: true });
      const mid = (Ls.south + Ls.north) / 2;
      // the kick's banners: on the north face where the run kicks, on the south face where it lands; flags over the dip
      P.decor('routeMarker', Ls.kickX, Ls.north - 0.05, { y: Ls.deck + 0.6, yaw: Math.PI, tag: 'banner' });
      P.decor('routeMarker', Ls.x0 + 2, Ls.south + 0.05, { y: Ls.deck + 0.6, yaw: 0, tag: 'banner' });
      // the flag line strung ACROSS the slot, face to face (was a 1 m line along it, 1.6 m short of either face)
      P.decor('routeMarker', (Ls.dip.x0 + Ls.dip.x1) / 2, mid, { y: Ls.deck + 2.4, yaw: 0, scale: Ls.north - Ls.south, tag: 'flags' });
      P.out.routes.push({
        kind: 'lesson',
        start: { x: Ls.x1 + 5, y: Ls.deck, z: Ls.south - 1.2 },
        end: { x: Ls.landX, y: Ls.deck, z: Ls.south + 0.5 },
        moves: [
          { move: 'wallRun', at: { x: Ls.kickX, y: Ls.deck + 0.8, z: Ls.north - 0.4 }, solidKey: 'lesson-north' },
          { move: 'wallKick', at: { x: Ls.x0 + 1, y: Ls.deck + 0.8, z: Ls.south + 0.4 }, solidKey: 'lesson-south' },
        ],
        par: 2,
      });
    }
  }
  {
    const Gz = LEG3_GORGE;
    const boxes: Partial<Record<'east' | 'west', Box3>> = {};
    for (const f of Gz.faces) boxes[f.side] = P.solid(f.box, 'rock', { tag: 'run-rock', key: `gorge-${f.side}` }).box;
    // the runnable sides face each other: the lower-x face runs on its max x, the higher-x face on its min x
    const run = (side: 'east' | 'west') => {
      const b = boxes[side]!;
      const o = boxes[side === 'east' ? 'west' : 'east']!;
      return b.min.x > o.max.x ? { x: b.min.x, out: -1 } : { x: b.max.x, out: 1 };
    };
    for (const c of Gz.cues) {
      const r = run(c.face);
      P.decor('routeMarker', r.x + r.out * 0.05, c.z, { y: Gz.entryDeck.y + 0.6, yaw: r.out > 0 ? Math.PI / 2 : -Math.PI / 2, tag: 'banner' });
    }
    P.out.checks.gorge = { east: boxes.east!, west: boxes.west!, entryFace: Gz.entryFace, entry: { ...Gz.entryDeck }, far: { ...Gz.farDeck }, pit: { ...Gz.pit } };
    // THE FALLEN BRIDGE (the lead: "the way across is gone, run the walls", read from the entry deck): a broken plank
    // deck stub over each lip and its two posts — kept off both run lines (≥ 0.5 m from each runnable side plus a body's
    // width from the entry face's): on the entry side toward the open west (the second face starts at z 442), on the far
    // side between the two lines.
    {
      const eRun = run(Gz.entryFace).x;
      const lo = Math.min(run('east').x, run('west').x);
      const hi = Math.max(run('east').x, run('west').x);
      const sides: { x0: number; x1: number; lip: number; y: number; dir: 1 | -1; key: string; post: number }[] = [
        { x0: lo + 0.1, x1: eRun - 1.4, lip: Gz.entryDeck.z1, y: Gz.entryDeck.y, dir: 1, key: 'entry', post: 1.15 },
        // (the far deck is within 30 m of the Ronin's court: its posts are snapped stumps ≤ 0.6 m — no perch)
        // (its west edge 1.4 m off the west run line, not 0.6: a 0.6 m gap to the run-rock's face held a body in mid-air at
        // (12.65, 50.16, 471.35) — the lead's crease; at 1.4 m a body falls clean through. The world coder, with my say-so.)
        { x0: lo + 1.4, x1: hi - 1.3, lip: Gz.farDeck.z0, y: Gz.farDeck.y, dir: -1, key: 'far', post: 0.55 },
      ];
      for (const b of sides) {
        const top = b.y + 0.03;
        // (the far deck's ground levels 2 m past its lip — the 2 m grid's vertex at the lip is the pit's: the far stub lies
        // back over that slope onto the level deck, its posts on the deck)
        // (the stub: the bridge's broken end, 1.2 m over each lip; the far one lies back onto the level deck as before)
        const [z0, z1] = b.dir > 0 ? [b.lip, b.lip + 1.2] : [b.lip - 1.2, b.lip + 2.4];
        P.solid(box3(b.x0, top - 0.47, z0, b.x1, top, z1), 'wood', { tag: 'broken-bridge', key: `gorge-stub-${b.key}` });
        const zp = b.dir > 0 ? b.lip - 0.55 : b.lip + 2.4;
        for (const x of [b.x0, b.x1 - 0.3]) P.solid(box3(x, b.y - 0.4, zp, x + 0.3, b.y + b.post, zp + 0.3), 'wood', { tag: 'broken-bridge-post', key: `gorge-post-${b.key}` });
      }
    }
    // THE FIRST SPAN (the lead's ruling: the entry deck flat to its lip; the far lip has a stub, so the same): the entry
    // deck's last 2 m and the far deck's first 2.4 m (to the snapped posts), between the slot's runnable sides
    {
      const lo = Math.min(run('east').x, run('west').x);
      const hi = Math.max(run('east').x, run('west').x);
      P.out.checks.spans = [
        fallenSpan(P, { x0: lo, x1: hi, z0: Gz.entryDeck.z0, z1: Gz.entryDeck.z1, y: Gz.entryDeck.y, floor: SLOT.pit.y, key: 'entry', lift: 0.01, abut: { z0: Gz.entryDeck.z1 - 2, z1: Gz.entryDeck.z1 } }),
        // (NO FAR SPAN — the lead's ruling from the movement coder's trace: at the LANDING lip a box face standing at the lip
        // caught arrivals a few cm low in a wall slide and threw them back into the pit; the terrain lip and the stub only)
      ];
    }
    const e = run('east');
    const w = run('west');
    P.out.routes.push({
      kind: 'entry',
      mandatory: true,
      start: { x: SLOT.x, y: Gz.entryDeck.y, z: Gz.entryDeck.z0 + 1 },
      end: { x: SLOT.x, y: Gz.farDeck.y, z: Gz.farDeck.z0 + 2 },
      moves: [
        { move: 'wallRun', at: { x: e.x + e.out * 0.4, y: Gz.entryDeck.y + 0.8, z: 444 }, solidKey: 'gorge-east' },
        { move: 'wallKick', at: { x: w.x + w.out * 0.4, y: Gz.entryDeck.y + 0.8, z: 456 }, solidKey: 'gorge-west' },
        { move: 'wallKick', at: { x: SLOT.x, y: Gz.farDeck.y, z: Gz.farDeck.z0 + 2 }, solidKey: 'gorge-east' },
      ],
      par: 5,
    });
  }
  // the terrace stairs (the far deck → the terrace), treads along x
  {
    const S = pts('terrace-stairs');
    if (S.length === 2) {
      const [a, b] = S;
      const steps = Math.ceil(Math.abs(b.y - a.y) / 0.18);
      const zc = (a.z + b.z) / 2;
      const hw = 3 / 2 + 0.5;
      for (let i = 0; i < steps; i++) {
        const x0 = a.x + ((b.x - a.x) * i) / steps;
        const x1 = a.x + ((b.x - a.x) * (i + 1)) / steps;
        const top = a.y + ((b.y - a.y) * (i + 1)) / steps;
        const g = P.range(Math.min(x0, x1), zc - hw, Math.max(x0, x1), zc + hw);
        P.solid(box3(Math.min(x0, x1), Math.min(g.min, top) - 0.6, zc - hw, Math.max(x0, x1), Math.round(top * 1000) / 1000, zc + hw), 'stone', { tag: 'temple-step', key: `terrace-step-${i}` });
      }
      P.out.paths.push({ id: 'terrace-stairs', points: S, width: 3, surface: 'stairs', main: true });
    }
  }
  // the leg's resume shrine beside the far deck, off the landing line
  shrine(P, th, LEG3.shrines.gorge);
  // the shrine stairs down to A3's gate: 4 m wide, within the gate's x (39…43)
  {
    const S = pts('shrine-stairs');
    if (S.length === 2) {
      const [a, b] = S;
      const steps = Math.ceil(Math.abs(b.y - a.y) / 0.18);
      for (let i = 0; i < steps; i++) {
        const z0 = a.z + ((b.z - a.z) * i) / steps;
        const z1 = a.z + ((b.z - a.z) * (i + 1)) / steps;
        const top = a.y + ((b.y - a.y) * (i + 0)) / steps - (b.y < a.y ? 0 : 0);
        const g = P.range(39, z0, 43, z1);
        P.solid(box3(39, Math.min(g.min, top) - 0.6, z0, 43, Math.round(top * 1000) / 1000, z1), 'stone', { tag: 'temple-step', key: `shrine-step-${i}` });
      }
      P.out.paths.push({ id: 'shrine-stairs', points: S, width: 3, surface: 'stairs', main: true });
    }
  }
  // the court: A3's fort box, gate and posts (the world coder's rects; the layout's posts)
  const a3 = ctx.layout.stops.find((s) => s.id === 'A3' && s.pad);
  if (a3?.pad) {
    const pad = a3.pad;
    const posts: { x: number; y: number; z: number; reach: number }[] = [{ x: a3.centre[0], y: a3.y, z: a3.centre[1], reach: VISION.boss + SHRINE.reachPlus }];
    for (const g of ctx.layout.groups) if (g.stop === 'A3') g.members.forEach(() => posts.push({ x: g.at[0], y: a3.y, z: g.at[1], reach: VISION.phantom + SHRINE.reachPlus }));
    P.out.checks.court = { box: box3(pad.x0, a3.y - 1, pad.z0, pad.x1, a3.y + 12, pad.z0 + 32.4), gate: { x: pad.x0 + 11, z: pad.z0 }, posts };
  }
  // no tree against anything we built
  // (the gates' wood's trunk columns are trees themselves, kept ≥ TREE.minGap from every solid: they clear nothing round them)
  for (const q of P.out.solids) if (q.tag !== 'torii-post' && q.tag !== 'trunk') P.clear(q.box.min.x - 2, q.box.min.z - 2, q.box.max.x + 2, q.box.max.z + 2, { trees: true, undergrowth: false, zones: false });
  for (const [x, z, name] of [[27, 300, 'the gates'], [40, 352, 'the crossing'], [18, 428, 'the gorge deck']] as [number, number, string][]) P.out.checkpoints.push({ pos: feet(th, x, z), name });
  for (const [id, name, x, z, yaw] of [
    ['leg3-gates', 'Leg 3: the thousand gates', -8, 256, 0.3],
    ['leg3-waystation', 'Leg 3: the waystation', 43.5, 359, 0.36],
    ['leg3-switchbacks', 'Leg 3: the switchbacks', 58, 395, -1.5],
    ['leg3-gorge', 'Leg 3: the gorge deck', 16, 430, 0],
  ] as [string, string, number, number, number][])
    P.out.sections.push({ id, name, pos: feet(th, x, z), yaw, skip: 2 });
  return P.out;
}

/** THE BACK GATE's CENTRED LINE (the user's pick): the route's thousand-gates line with its start rebuilt to run on the
 *  centre line of seal 2's opening (the seal box beside the route's start) through the gate's depth, `GATE_PATH_Z`, with
 *  quadratic lead-in / lead-out curves tangent to the straight; the rest of the route unchanged. Heights: the route's,
 *  interpolated along z. Exported for the tests. */
export const GATE_PATH_Z = { z0: 249.9, z1: 254.5 } as const;
export function gatePathCentred(route: Vec3[], seals: readonly { min: Vec3; max: Vec3 }[]): Vec3[] {
  const [a, , c] = route; // the door (−11, 246), the old corner (−5, 252), the road's point past the gate (−2, 261)
  const gate = seals.find((b) => b.min.z < GATE_PATH_Z.z1 && b.max.z > GATE_PATH_Z.z0 && b.min.x < a.x + 12 && b.max.x > a.x);
  if (!gate || route.length < 3) return route;
  const cx = (gate.min.x + gate.max.x) / 2;
  const yAt = (z: number): number => {
    for (let k = 1; k < route.length; k++) {
      const p = route[k - 1],
        q = route[k];
      if ((z - p.z) * (z - q.z) <= 0 && q.z !== p.z) return p.y + ((q.y - p.y) * (z - p.z)) / (q.z - p.z);
    }
    return route[0].y;
  };
  const bez = (p0: { x: number; z: number }, p1: { x: number; z: number }, p2: { x: number; z: number }, n: number, from: number): Vec3[] => {
    const out: Vec3[] = [];
    for (let i = from; i <= n; i++) {
      const t = i / n;
      const x = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
      const z = (1 - t) * (1 - t) * p0.z + 2 * (1 - t) * t * p1.z + t * t * p2.z;
      out.push({ x: +x.toFixed(3), y: +yAt(z).toFixed(3), z: +z.toFixed(3) });
    }
    return out;
  };
  const inA = { x: cx, z: GATE_PATH_Z.z0 };
  const outB = { x: cx, z: GATE_PATH_Z.z1 };
  return [
    a,
    ...bez(a, { x: cx, z: GATE_PATH_Z.z0 - 2.4 }, inA, 6, 1), // in: tangent along +z at the gate's south face
    ...bez(outB, { x: cx, z: GATE_PATH_Z.z1 + 2.3 }, c, 6, 0), // out: tangent along +z at the north face, on to the road
    ...route.slice(3),
  ];
}

/** THE GATES' WOOD (`LEG3.wood`): trees and undergrowth round the thousand gates, so the tunnel reads as cut through a forest.
 *  Trees as the finished level shapes every tree — decor plus its trunk column (wood / trunk / cylinder, `TRUNK_COLUMN_HEIGHT`
 *  over the ground, never climbable) — each ≥ `TREE.minGap` from every solid of the leg and of the ground (the assembly's trunks
 *  and rocks: its trees and scrub all stay; only its later rock pass is cleared round a new trunk);
 *  none where its column's top would be a standing place within reach of a containment line (the gates' own rule for their
 *  post tops); none on ground steeper than `slope`, by water, by the seals, in the clearing or near K1's ambusher. The
 *  understory is decor only. Seeded from the journey's seed: every seed its own wood, each stable. */
/** THE GATES' WOOD as its own structure, applied at the very END of the build (leg 4's late list, as the Ronin's cemetery):
 *  no solid, decor or zone id anywhere moves — main's rule (journeyA3 pins them). Built from the leg-4 context: its ground
 *  carries every solid of legs 1–3 (the trunks keep TREE.minGap from all of it; the assembly's trees and scrub stay). */
/** THE STREAM DECK, ORIENTED: one plank deck along the road's heading where it crosses the stream (`route`: the layout's
 *  stream-bridge), from 1.75 m before its wet stretch to 1.75 m past it, `width` wide, its ends square to the heading, one
 *  flat top (the higher bank + 0.05, as every crossing deck). Collision is a run of axis-aligned SLICES — z bands `slice` m
 *  deep, each the largest box INSIDE the rotated deck over its band: their union never leaves the drawn deck (no edge pokes
 *  out over the stream or a bank), and leaves at most `slice` × tan(heading) of jag inside its edges; every slice shares the
 *  top (no lip). `mid` is the slice under the deck's centre (leg 3 keeps it where the axis-aligned deck was: no id moves). */
export const STREAM_DECK = { width: 2.8, overhang: 1.75, bearing: 1.5, slice: 0.25, depth: 0.32, flush: 0.02, blend: 1 };
export const STREAM_DECK_ON = { on: true };
/** the bearings' grading (`gradeDeckBearings`): off until it is ruled (see where leg 3 calls it) */
export const STREAM_DECK_GRADE = { on: false };
export function streamDeck(route: Vec3[], phys: PhysicsWorld, hf: { height(x: number, z: number): number }) {
  const D = STREAM_DECK;
  const smp: { x: number; z: number; s: number; k: number; wet: boolean }[] = [];
  let acc = 0;
  for (let k = 0; k + 1 < route.length; k++) {
    const a = route[k];
    const b = route[k + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < L; t += 0.25) {
      const x = a.x + ((b.x - a.x) * t) / L;
      const z = a.z + ((b.z - a.z) * t) / L;
      smp.push({ x, z, s: acc + t, k, wet: !!phys.waterAt(x, z) });
    }
    acc += L;
  }
  const i0 = smp.findIndex((q) => q.wet);
  if (i0 < 0) return null;
  let i1 = i0;
  while (i1 + 1 < smp.length && smp.slice(i1 + 1, i1 + 9).some((q) => q.wet)) i1++;
  // (the heading: the route's segment under the wet stretch's middle; the deck's axis is that segment's line)
  const mid = smp[Math.round((i0 + i1) / 2)];
  const a = route[mid.k];
  const b = route[mid.k + 1];
  const Lk = Math.hypot(b.x - a.x, b.z - a.z);
  const f = { x: (b.x - a.x) / Lk, z: (b.z - a.z) / Lk };
  const r = { x: f.z, z: -f.x };
  const segStart = smp.find((q) => q.k === mid.k)!.s;
  const at = (s: number) => ({ x: a.x + f.x * (s - segStart), z: a.z + f.z * (s - segStart) });
  // (each end overhangs the wet stretch until its first `bearing` m is dry ACROSS THE WHOLE WIDTH — the banks run skew to
  // the deck, so its corners meet the water before its centreline does; the validator's dry bearing)
  const rr = { x: f.z, z: -f.x };
  const dryFrom = (s: number, dir: number) => {
    for (let k = 0; k * 0.25 <= D.bearing + 1e-9; k++)
      for (const v of [-D.width / 2 + 0.2, 0, D.width / 2 - 0.2]) {
        const p = at(s + dir * k * 0.25);
        if (phys.waterAt(p.x + rr.x * v, p.z + rr.z * v)) return false;
      }
    return true;
  };
  let s0 = smp[i0].s - D.overhang;
  let s1 = smp[i1].s + D.overhang;
  while (!dryFrom(s0, 1) && smp[i0].s - s0 < 6) s0 -= 0.25;
  while (!dryFrom(s1, -1) && s1 - smp[i1].s < 6) s1 += 0.25;
  const c = at((s0 + s1) / 2);
  const length = s1 - s0;
  const ends = [at(s0), at(s1)];
  // (FLUSH ENDS — the captain and World Art 2: the deck RISES from bank to bank. Each end's top is its bank — sampled 0.1 m
  // in from the end, on the axis, as the validator does — plus `STREAM_DECK.flush`; between them the top is linear along
  // the deck. Each slice takes the top at its own centre, so neighbouring slices differ by about a centimetre: no lip.)
  const bank = [at(s0 + 0.1), at(s1 - 0.1)].map((q) => hf.height(q.x, q.z));
  const tops: [number, number] = [Math.round((bank[0] + D.flush) * 1000) / 1000, Math.round((bank[1] + D.flush) * 1000) / 1000];
  const topAtU = (u: number) => tops[0] + ((tops[1] - tops[0]) * Math.max(0, Math.min(1, (u + (s1 - s0) / 2) / (s1 - s0))));
  const top = Math.max(tops[0], tops[1]);
  const hl = length / 2;
  const hw = D.width / 2;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: c.x + f.x * u * hl + r.x * v * hw, z: c.z + f.z * u * hl + r.z * v * hw }));
  // the deck's x-range at a given z (its cross-section: the polygon's edges crossing the line)
  const xsAt = (z: number): [number, number] | null => {
    const xs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const p = corners[i];
      const q = corners[(i + 1) % 4];
      if ((p.z - z) * (q.z - z) <= 0 && Math.abs(q.z - p.z) > 1e-9) xs.push(p.x + ((z - p.z) * (q.x - p.x)) / (q.z - p.z));
    }
    return xs.length >= 2 ? [Math.min(...xs), Math.max(...xs)] : null;
  };
  const zMin = Math.min(...corners.map((q) => q.z));
  const zMax = Math.max(...corners.map((q) => q.z));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const bands: Box3[] = [];
  for (let z = zMin; z < zMax - 1e-6; z += D.slice) {
    const za = z;
    const zb = Math.min(zMax, z + D.slice);
    const A = xsAt(za + 1e-6);
    const B = xsAt(zb - 1e-6);
    if (!A || !B) continue;
    const lo = Math.max(A[0], B[0]);
    const hi = Math.min(A[1], B[1]);
    if (hi - lo < 0.3) continue;
    // (this slice's top: the deck's at the slice's centre, measured along the deck from its centre)
    const ux = (lo + hi) / 2 - c.x;
    const uz = (za + zb) / 2 - c.z;
    const tb = r3(topAtU(ux * f.x + uz * f.z));
    bands.push(box3(r3(lo), r3(tb - D.depth), r3(za), r3(hi), tb, r3(zb)));
  }
  const bz = (q: Box3) => (q.min.z + q.max.z) / 2;
  const midIdx = bands.reduce((m, q, i) => (Math.abs(bz(q) - c.z) < Math.abs(bz(bands[m]) - c.z) ? i : m), 0);
  const aabb = box3(r3(Math.min(...corners.map((q) => q.x))), r3(Math.min(...tops) - D.depth), r3(zMin), r3(Math.max(...corners.map((q) => q.x))), top, r3(zMax));
  // (the stepping stones' line, exactly where it was: from the box the old axis-aligned deck had — `crossingDeck`'s rule, the
  // wet stretch's x-span + 1.2 m each side (≥ 3 m wide), its z-ends ± 1.75 m — never from this deck's bounding box)
  const wetXs = smp.slice(i0, i1 + 1).map((q) => q.x);
  const oldW = Math.max(3, Math.max(...wetXs) - Math.min(...wetXs) + 2.4);
  const stones = { x: (Math.min(...wetXs) + Math.max(...wetXs)) / 2 + 4 + oldW / 2, z0: Math.min(smp[i0].z, smp[i1].z) - 1.75, z1: Math.max(smp[i0].z, smp[i1].z) + 1.75 };
  return { cx: r3(c.x), cz: r3(c.z), yaw: Math.atan2(f.x, f.z), length: r3(length), width: D.width, top, tops, ends, corners, bands, mid: midIdx, aabb, stones };
}
/** the stream deck, once per terrain: leg 3 computes it (and grades its bearings), the late slices reuse it */
const STREAM_DECK_OF = new WeakMap<object, ReturnType<typeof streamDeck>>();
/** THE DECK's BEARINGS GRADED (the captain, 546dfca1: "level the ground under each end across the deck's width"): under each
 *  end's 1.5 m bearing, across the deck's whole width, every DRY vertex of the cells it covers is set to the deck's top there
 *  − `STREAM_DECK.flush`, blended out over `STREAM_DECK.blend` m; a wet vertex (the stream's bed) is never touched. Returns
 *  the vertices it changed (index → old height). */
export function gradeDeckBearings(t: TerrainData, SD: NonNullable<ReturnType<typeof streamDeck>>, phys: PhysicsWorld): Map<number, number> {
  const D = STREAM_DECK;
  const fx = Math.sin(SD.yaw);
  const fz = Math.cos(SD.yaw);
  const hl = SD.length / 2;
  const hw = SD.width / 2;
  const cs = t.cellSize;
  const topAt = (u: number) => SD.tops[0] + ((SD.tops[1] - SD.tops[0]) * (Math.max(-hl, Math.min(hl, u)) + hl)) / SD.length;
  const bear = [
    { u0: -hl, u1: -hl + D.bearing },
    { u0: hl - D.bearing, u1: hl },
  ];
  const xs = SD.corners.map((q) => q.x);
  const zs = SD.corners.map((q) => q.z);
  const pad = cs + D.blend + 1;
  const c0 = Math.max(0, Math.floor((Math.min(...xs) - pad - t.originX) / cs));
  const c1 = Math.min(t.cols - 1, Math.ceil((Math.max(...xs) + pad - t.originX) / cs));
  const r0 = Math.max(0, Math.floor((Math.min(...zs) - pad - t.originZ) / cs));
  const r1 = Math.min(t.rows - 1, Math.ceil((Math.max(...zs) + pad - t.originZ) / cs));
  const changed = new Map<number, number>();
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const x = t.originX + c * cs;
      const z = t.originZ + r * cs;
      if (phys.waterAt(x, z)) continue;
      const u = (x - SD.cx) * fx + (z - SD.cz) * fz;
      const v = (x - SD.cx) * fz - (z - SD.cz) * fx;
      for (const b of bear) {
        // (the distance from the bearing's rectangle, in the deck's frame; within one cell of it the vertex is part of a cell
        // the bearing covers — flat; beyond, blended out)
        const du = Math.max(b.u0 - u, 0, u - b.u1);
        const dv = Math.max(Math.abs(v) - hw, 0);
        const d = Math.hypot(du, dv);
        const w = d <= cs ? 1 : d <= cs + D.blend ? 1 - (d - cs) / D.blend : 0;
        if (w <= 0) continue;
        const i = r * t.cols + c;
        const target = topAt(Math.max(b.u0, Math.min(b.u1, u))) - D.flush;
        if (!changed.has(i)) changed.set(i, t.heights[i]);
        (t.heights as number[])[i] = Math.round((changed.get(i)! + w * (target - changed.get(i)!)) * 1000) / 1000;
      }
    }
  return changed;
}
/** the stream deck's other slices, applied at the very end of the build (after the gates' wood): no id anywhere moves */
export function journeyStreamDeck(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const route = (ctx.layout.paths.find((q) => q.id === 'stream-bridge')?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  const SD = STREAM_DECK_OF.get(ctx.terrain) ?? streamDeck(route, phys, P.hf);
  if (SD) SD.bands.forEach((b, i) => { if (i !== SD.mid) P.solid(b, 'wood', { tag: 'bridge-slice', key: `stream-bridge-${i}` }); });
  return P.out;
}
export function journeyGatesWood(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const route = (ctx.layout.paths.find((q) => q.id === 'thousand-gates')?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  const gi = ctx.info.grid;
  const containAt = (x: number, z: number) => ctx.info.containD[Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)))];
  const sealTop = (x: number, z: number) => ctx.seals.reduce((m, b) => (Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) < 60 ? Math.max(m, b.max.y) : m), -Infinity);
  gatesWood(P, ctx, gatePathCentred(route, ctx.seals), phys, containAt, sealTop);
  return P.out;
}
/** the gates' wood on or off (one feature: off, the journey is as before it) */
export const GATES_WOOD_ON: { on: boolean; debug?: [number, number, string][] } = { on: true };
export function gatesWood(
  P: Parts,
  ctx: JourneyCtx,
  line: { x: number; z: number }[],
  phys: PhysicsWorld,
  containAt: (x: number, z: number) => number,
  sealTop: (x: number, z: number) => number,
): { trees: number; maples: number; pines: number; under: number; scrub: number } {
  const W = LEG3.wood;
  const th = (x: number, z: number) => P.hf.height(x, z);
  // (the slope a plant stands on, from the FOUR vertices of its own terrain cell only — so no plant depends on a neighbouring
  // cell's ground: a late ground edit there leaves it as it was)
  const T = ctx.terrain;
  const slopeAt = (x: number, z: number) => {
    const c = Math.max(0, Math.min(T.cols - 2, Math.floor((x - T.originX) / T.cellSize)));
    const r = Math.max(0, Math.min(T.rows - 2, Math.floor((z - T.originZ) / T.cellSize)));
    const h = (i: number, j: number) => T.heights[(r + j) * T.cols + c + i];
    const g = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1)), Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / T.cellSize;
    return (Math.atan(g) * 180) / Math.PI;
  };
  // (a seed per grid cell — the journey's seed and the cell — so a spot's draw never depends on another spot's outcome: a
  // late ground edit that changes one spot changes that spot alone, nothing downstream)
  let rng = new Rng(1);
  const cellRng = (pass: number, gx: number, gz: number) =>
    (rng = new Rng(((Math.imul(ctx.seed, 73856093) ^ Math.imul(Math.round(gx * 10) + pass * 7919, 19349663) ^ Math.imul(Math.round(gz * 10), 83492791)) >>> 0) || 1));
  const dLine = (x: number, z: number) => {
    let d = Infinity;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }
    return d;
  };
  const C = LEG3.clearing;
  const reject: Record<string, number> = {};
  let at: [number, number] = [0, 0];
  const no = (why: string) => ((reject[why] = (reject[why] ?? 0) + 1), GATES_WOOD_ON.debug?.push([at[0], at[1], why]), false);
  const kept = (x: number, z: number, tall: boolean) => {
    if (x > C.x0 - W.clearing && x < C.x1 + W.clearing && z > C.z0 - W.clearing && z < C.z1 + W.clearing) return no('clearing');
    if (tall && Math.hypot(x - LEG3.K1[0], z - LEG3.K1[1]) < W.k1) return no('K1');
    if (ctx.seals.some((b) => Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) < W.seal)) return no('seal');
    for (const st of ctx.layout.stops)
      for (const q of [st.pad, ...(st.annex ?? [])])
        if (q && x > q.x0 - W.stop && x < q.x1 + W.stop && z > q.z0 - W.stop && z < q.z1 + W.stop) return no('stop');
    for (const [dx, dz] of [[0, 0], [W.water, 0], [-W.water, 0], [0, W.water], [0, -W.water]]) if (phys.waterAt(x + dx, z + dz)) return no('water');
    return true;
  };
  const xs = line.map((p) => p.x);
  const zs = line.map((p) => p.z);
  const far = Math.max(W.pine.d[1], W.maple.d[1]);
  const x0 = Math.min(...xs) - far;
  const x1 = Math.max(...xs) + far;
  const z0 = Math.min(...zs) - far;
  const z1 = Math.max(...zs) + far;
  // (trunks: kept clear of every solid the leg has placed so far and of each other by TREE.minGap)
  // (the relief's rocks and the ground's own solids count too; the assembly's later rock pass is cleared round each trunk)
  const solids: Box3[] = [...P.out.solids.map((q) => q.box), ...ctx.ground.solids.map((q) => q.box)];
  const gapOk = (b: Box3) =>
    solids.every((o) => Math.max(o.min.x - b.max.x, b.min.x - o.max.x, o.min.z - b.max.z, b.min.z - o.max.z) >= TREE.minGap);
  const out = { trees: 0, maples: 0, pines: 0, under: 0, scrub: 0 };
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  for (let gz = z0; gz <= z1; gz += W.cell)
    for (let gx = x0; gx <= x1; gx += W.cell) {
      cellRng(1, gx, gz);
      const x = r3(gx + rng.range(0, W.cell));
      const z = r3(gz + rng.range(0, W.cell));
      const d = dLine(x, z);
      at = [x, z];
      const pick = rng.next();
      const maple = d >= W.maple.d[0] && d <= W.maple.d[1] && (d < W.pine.d[0] || pick < 0.7);
      const pine = !maple && d >= W.pine.d[0] && d <= W.pine.d[1];
      if (!maple && !pine) continue;
      if (!kept(x, z, true)) continue;
      // (a bank refused a tree by the perch or slope rule gets TALL SCRUB instead — decor, no collider, no perch — so the
      // tunnel's near banks read as wood where a trunk may not stand: the captain's (b), World Art 2's open near bank)
      const scrub = () => {
        if (slopeAt(x, z) > 45) return;
        P.decor('maple', x, z, { y: th(x, z), yaw: r3(rng.range(0, Math.PI * 2)), scale: r3(rng.range(W.scrub[0], W.scrub[1])), tag: 'shrub' });
        out.scrub++;
      };
      if (slopeAt(x, z) > W.slope) { no('slope'); scrub(); continue; }
      const kind = maple ? 'maple' : 'pine';
      const R = maple ? W.maple.scale : W.pine.scale;
      const scale = r3(rng.range(R[0], R[1]));
      const seed = rng.int(1, 1 << 30);
      const r = trunkBaseRadius(kind, scale, seed) as number;
      const y = th(x, z);
      // (the gates' rule for a standing top: none within 30 m of a containment line whose top is < 8.2 m over it)
      if (containAt(x, z) <= 30 + 3 && sealTop(x, z) - (y + TRUNK_COLUMN_HEIGHT) < 8.2 + 0.3) { no('containment'); scrub(); continue; }
      const box = box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r);
      if (!gapOk(box)) { no('gap'); continue; }
      P.decor(kind, x, z, { y, scale, seed, yaw: r3(rng.range(0, Math.PI * 2)), tag: 'gates-wood' });
      P.solid(box, 'wood', { tag: 'trunk', shape: 'cylinder' });
      solids.push(box);
      // (the assembly's trees and scrub stay — the gap is kept to their trunks above; only its later rock pass is cleared round it)
      const c = r + TREE.minGap + 0.5;
      P.clear(x - c, z - c, x + c, z + c, { trees: false, undergrowth: false, zones: false, rocks: true });
      out.trees++;
      if (maple) out.maples++;
      else out.pines++;
    }
  // the understory (decor only): shrubs, autumn scrub, ferns, mossy stones
  for (let gz = z0; gz <= z1; gz += W.under.cell)
    for (let gx = x0; gx <= x1; gx += W.under.cell) {
      cellRng(2, gx, gz);
      const x = r3(gx + rng.range(0, W.under.cell));
      const z = r3(gz + rng.range(0, W.under.cell));
      const d = dLine(x, z);
      const pick = rng.next();
      if (d < W.under.d[0] || d > W.under.d[1] || !kept(x, z, pick < 0.55) || slopeAt(x, z) > 45) continue;
      const y = th(x, z);
      const yaw = r3(rng.range(0, Math.PI * 2));
      if (pick < 0.3) P.decor('grass', x, z, { y, yaw, scale: r3(rng.range(0.9, 1.5)), tag: 'bush' });
      else if (pick < 0.55) P.decor('maple', x, z, { y, yaw, scale: r3(rng.range(0.5, 0.8)), tag: 'shrub' });
      else if (pick < 0.88) P.decor('grass', x, z, { y, yaw, scale: r3(rng.range(0.5, 0.9)), tag: 'fern' });
      else P.decor('rock', x, z, { y, yaw, scale: r3(rng.range(0.3, 0.6)), tag: 'moss' });
      out.under++;
    }
  P.out.checks.gatesWood = { ...out, reject };
  return out;
}
