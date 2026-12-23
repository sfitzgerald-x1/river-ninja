import { addWaystationSquareProps } from './waystationSquare';
// THE JOURNEY, LEG 3 — the Ronin's country (the lead's approved plan PLAN-leg3.md + rulings, 2026-12-19): the thousand
// gates (a torii tunnel), the gate clearing (the first phantom), the side stream's plank bridge and stones, the waystation
// (tea house, storehouse, two cottages, a well, the entry torii, a kitchen garden; its shrine is gone: `WAYSTATION_SHRINE_GONE`;
// `WAYSTATION_VILLAGE_ON`: three more houses, a low fence round it and its fire in the open),
// the switchbacks (cues on the two runnable slabs, the landing's ambush, a rail on its downhill edge) and
// THE SLOT GORGE (the first required wall run: two faces 3.2 m apart over a 36 m dry pit), the resume shrine at the
// gorge's far deck, the shrine stairs down to A3's gate. Frame: +Y up, −X is EAST.
import type { Level } from '../../core/contract';
import { box3, Rng, yawOf, type Box3, type Vec3 } from '../../core/math';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { TREE } from '../metrics';
import { PhysicsWorld } from '../../core/physics';
import { TORII, toriiScale } from '../ascent/kit';
import { LEG3_SLOT, slotFaces } from '../relief';
import { SHRINE, VISION } from '../shrines';
import { Parts, fallenSpan } from './kit';
import { crossingDeck, feet, fightGround, fence, shrine, torii } from './leg2';
import { CAMPFIRES_OPEN } from './campfiresOn';
import { LESSON_PLACE } from './lesson';
import { oldStreamDeck, STREAM_DECK_OF, STREAM_DECK_ON, streamDeck } from './streamDeck';
import type { JourneyCtx, LegStructures } from './types';
import { WAYSTATION_VILLAGE as VILLAGE, WAYSTATION_VILLAGE_ON } from './waystationVillageOn';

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

/** THE POSTS NEAR THE KNIGHT shed him (`LEG3.knight`). Off: every post as it was */
export const KNIGHT_POSTS_ON = { on: true };
/** THE WAYSTATION's SHRINE, TAKEN OUT (the captain and the lead, 2026-12-23): its checkpoint and its marker lantern only; the square stays as
 *  open as it was. Its number, 13, stays unused, and a run saved there comes back at the Empress's exit (ascent/journey.ts). Off: it stands */
export const WAYSTATION_SHRINE_GONE = { on: true };
export const LEG3 = {
  groupBase: 230,
  clearing: { x0: 20, z0: 304, x1: 34, z1: 318 },
  /** THE KNIGHT's ground (a heavy samurai guards the road here) and how far round it (m) the gates' posts shed whoever lands on them:
   *  from their tops a player could throw at him from a place he cannot walk to */
  knight: { x0: 20, z0: 304, x1: 34, z1: 318, sheds: 26 },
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
    /** the trunks' clearances (the lead's play-side rules for #482): ≥ `gap` m from every solid (no 0.5–1.4 m slot), ≥ `post`
     *  m from a gate's post, ≥ `rim` m (+ its radius) from a containment line, ≥ `wash` m off every route's half-width, and
     *  off every sight line between a leg-3 enemy within `sight` m and the gates' road. A drawn tree that breaks one steps to
     *  the nearest spot within `step` m that keeps them all */
    gap: 1.41,
    step: 4,
    post: 2.0,
    rim: 2.0,
    wash: 1.5,
    sight: 40,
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
    /** (where it stood: built only with `WAYSTATION_SHRINE_GONE` off) */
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
          const post = P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TORII.postH * sc, pz + r), 'wood', { tag: 'torii-post', shape: 'cylinder' });
          // (nobody rests on a post within a throw of the knight's ground)
          const K = LEG3.knight;
          if (KNIGHT_POSTS_ON.on && Math.hypot(Math.max(K.x0 - px, 0, px - K.x1), Math.max(K.z0 - pz, 0, pz - K.z1)) <= K.sheds) Object.assign(post, { climbable: false, slideTop: true });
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
  const oldDeck = SD ? oldStreamDeck(pts('stream-bridge'), phys, ctx.terrain) : null;
  if (SD) {
    STREAM_DECK_OF.set(ctx.terrain, SD);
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
    // (the old straight deck's x, whichever deck is built: the stones stay where they are)
    const deck = oldDeck ?? P.out.checks.bridges.find((b) => b.name === 'stream-bridge');
    const x = deck ? (deck.box.min.x + deck.box.max.x) / 2 + 4 + (deck.box.max.x - deck.box.min.x) / 2 : 40;
    const z0 = deck ? deck.box.min.z : 336;
    const z1 = deck ? deck.box.max.z : 346;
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
  if (WAYSTATION_VILLAGE_ON.on) {
    // (the fire in the middle of the open square, two seat stones by it and the resting blade's own. As many pieces as below: no later decor id moves)
    P.clear(44.0, 380.0, 53.0, 389.0, { trees: true, undergrowth: true, zones: true });
    P.clear(VILLAGE.x0, VILLAGE.z0, VILLAGE.x1, VILLAGE.z1, { trees: true, undergrowth: true, zones: false });
    P.decor('campfire', 48.5, 384.5, { scale: 0.9 });
    for (const [sx, sz, syaw] of [[47.0, 383.8, 0.4], [49.8, 385.2, 1.9], [45.5, 392.3, 2.7]] as [number, number, number][])
      P.decor('rock', sx, sz, { scale: 0.48, yaw: syaw, tag: 'seat-stone' });
  } else if (CAMPFIRES_OPEN.on) {
    // (out in the open square, ≥ 5.2 m from the storehouse eave and ≥ 7.8 m from the teahouse, cleared of shrubs, with seat stones)
    P.clear(42.5, 386.0, 51.5, 395.0, { trees: true, undergrowth: true, zones: true });
    P.decor('campfire', 47.0, 390.5, { scale: 0.9 });
    for (const [sx, sz, syaw] of [[45.5, 389.8, 0.4], [48.3, 391.2, 1.9], [45.5, 392.3, 2.7]] as [number, number, number][])
      P.decor('rock', sx, sz, { scale: 0.48, yaw: syaw, tag: 'seat-stone' });
  } else P.decor('campfire', 42.8, 395.2, { scale: 0.9 });
  {
    const S = LEG3.shrines.village;
    // (gone, its place is still cleared as `shrine` clears it: no tree, brush or thicket comes up in the square)
    if (WAYSTATION_SHRINE_GONE.on) P.clear(S.x - 4, S.z - 4, S.x + 4, S.z + 4, { trees: true, undergrowth: true, zones: true });
    else shrine(P, th, S);
  }
  // K2: the archer on the storehouse ridge (the roof line's payoff), a patrol at the shelf's north end, one resting by a
  // fire — all ≥ 30 m from where the Waystation shrine stood
  {
    const ridge = P.ridge(P.out.checks.buildings.find((b) => b.name === 'storehouse')!);
    fightGround(P, 'K2', LEG3.K2);
    P.out.squads.push({
      key: 'K2',
      members: [
        { kind: 'ninja', class: 'archer', pos: { x: ridge.x, y: ridge.y, z: ridge.z }, yaw: yawOf({ x: 52 - ridge.x, y: 0, z: 392 - ridge.z }), watch: [feet(th, 49, 372), feet(th, 58, 392)] },
        { kind: 'ninja', class: 'blade', pos: feet(th, 50, 392), yaw: Math.PI / 2, patrol: [feet(th, 50, 392), feet(th, 58, 393)] },
        WAYSTATION_VILLAGE_ON.on ? { kind: 'ninja', class: 'blade', pos: feet(th, 45.5, 392.3), yaw: yawOf({ x: 48.5 - 45.5, y: 0, z: 384.5 - 392.3 }), rest: 'sit' } : CAMPFIRES_OPEN.on ? { kind: 'ninja', class: 'blade', pos: feet(th, 45.5, 392.3), yaw: yawOf({ x: 47.0 - 45.5, y: 0, z: 390.5 - 392.3 }), rest: 'sit' } : { kind: 'ninja', class: 'blade', pos: feet(th, 44, 394.5), yaw: yawOf({ x: -1.2, y: 0, z: 0.7 }), rest: 'sit' },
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

  // ------------------------------------------------------------------------------------ the gorge
  // (where the lesson stood — ./lesson.ts: its pieces and its route are still built here, exactly as they were, for the build's
  // passes and the numbering, and taken off at the very end; the clear stays, so no rock or outcrop comes in their place)
  {
    const Q = LESSON_PLACE;
    const n0 = { solids: P.out.solids.length, decor: P.out.decor.length, routes: P.out.routes.length };
    for (const [name, z0, z1] of [['lesson-south', Q.south - Q.thick, Q.south], ['lesson-north', Q.north, Q.north + Q.thick]] as [string, number, number][])
      P.solid(box3(Q.x0, P.range(Q.x0, z0, Q.x1, z1).min - 0.6, z0, Q.x1, Q.top, z1), 'rock', { tag: 'run-rock', key: name });
    P.clear(Q.x0 - 0.5, Q.south - Q.thick - 0.5, Q.x1 + 0.5, Q.north + Q.thick + 0.5, { trees: false, undergrowth: false, zones: false, rocks: true, outcrops: true });
    P.decor('routeMarker', Q.kickX, Q.north - 0.05, { y: Q.deck + 0.6, yaw: Math.PI, tag: 'banner' });
    P.decor('routeMarker', Q.x0 + 2, Q.south + 0.05, { y: Q.deck + 0.6, yaw: 0, tag: 'banner' });
    P.decor('routeMarker', Q.flagsX, (Q.south + Q.north) / 2, { y: Q.deck + 2.4, yaw: 0, scale: Q.north - Q.south, tag: 'flags' });
    P.out.routes.push({
      kind: 'lesson',
      start: { x: Q.x1 + 5, y: Q.deck, z: Q.south - 1.2 },
      end: { x: Q.landX, y: Q.deck, z: Q.south + 0.5 },
      moves: [
        { move: 'wallRun', at: { x: Q.kickX, y: Q.deck + 0.8, z: Q.north - 0.4 }, solidKey: 'lesson-north' },
        { move: 'wallKick', at: { x: Q.x0 + 1, y: Q.deck + 0.8, z: Q.south + 0.4 }, solidKey: 'lesson-south' },
      ],
      par: 2,
    });
    P.out.gone = { solids: P.out.solids.slice(n0.solids), decor: P.out.decor.slice(n0.decor), routes: P.out.routes.slice(n0.routes) };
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
  // THE WAYSTATION's THREE NEW HOUSES AND ITS FENCE: after everything else the leg builds, so that no solid or decor of it gets another id
  if (WAYSTATION_VILLAGE_ON.on) {
    P.house('woods-store', 'storehouse', 60.2, 381.0, 6, 5, 3.7, '-x');
    P.house('cottage C', 'farm-tile', 49.5, 396.8, 6.5, 4.6, 3.65, '-z');
    P.house('west shed', 'storehouse', 28.0, 384.5, 5.0, 4.4, 3.4, '+x');
    // (both stand within 15 m of the storehouse's archer and as high as his feet less 1 m: each is a way up to him, eave to eave, and held as one)
    P.out.checks.roofLines.push(
      { name: "the west shed's roof line", houses: ['west shed', 'tea house', 'storehouse'], archerOn: 'storehouse' },
      { name: "cottage C's roof line", houses: ['cottage C', 'storehouse'], archerOn: 'storehouse' },
    );
    // (low enough to vault; open at the torii, and to the north and east where the road goes on)
    fence(P, 23.5, 364.0, 23.7, 399.5, 1.1); // west
    fence(P, 23.5, 399.3, 44.6, 399.5, 1.1); // north-west
    fence(P, 54.4, 399.3, 56.4, 399.5, 1.1); // north-east
    fence(P, 64.6, 364.0, 64.8, 389.0, 1.1); // east
    fence(P, 23.5, 364.0, 43.2, 364.2, 1.1); // south-west
    fence(P, 50.0, 364.0, 64.8, 364.2, 1.1);
    addWaystationSquareProps(P, th); // south-east
  }
  // no tree against anything we built
  // (the gates' wood's trunk columns are trees themselves, kept ≥ LEG3.wood.gap from every solid: they clear nothing round them)
  for (const q of P.out.solids) if (q.tag !== 'torii-post' && q.tag !== 'trunk') P.clear(q.box.min.x - 2, q.box.min.z - 2, q.box.max.x + 2, q.box.max.z + 2, { trees: true, undergrowth: false, zones: false });
  // (the gorge deck's: on the road, 3 m short of the run-rock that stands at (18, 428) on every seed; checkpointRoom.test)
  for (const [x, z, name] of [[27, 300, 'the gates'], [40, 352, 'the crossing'], [21, 427.2, 'the gorge deck']] as [number, number, string][]) P.out.checkpoints.push({ pos: feet(th, x, z), name });
  for (const [id, name, x, z, yaw] of [
    ['leg3-gates', 'Leg 3: the thousand gates', -8, 256, 0.3],
    ['leg3-waystation', 'Leg 3: the waystation', 43.5, 359, 0.36],
    ['leg3-switchbacks', 'Leg 3: the switchbacks', 58, 395, -1.5],
    ['leg3-gorge', 'Leg 3: the gorge deck', 21, 427.2, 0],
  ] as [string, string, number, number, number][])
    P.out.sections.push({ id, name, pos: feet(th, x, z), yaw, skip: 2 });
  // (its enemy posts, for the gates' wood's sight rule: the late structure keeps every sight line over the road as it was)
  GATES_WATCHERS.set(ctx.layout, [...P.out.squads, ...(P.out.also ?? []).flatMap((a) => a.structures.squads)].flatMap((q) => q.members.map((m) => ({ ...m.pos }))));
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
 *  over the ground, never climbable) — each ≥ `LEG3.wood.gap` from every solid of the leg and of the ground (the assembly's trunks
 *  and rocks: its trees and scrub all stay; only its later rock pass is cleared round a new trunk);
 *  none where its column's top would be a standing place within reach of a containment line (the gates' own rule for their
 *  post tops); none on ground steeper than `slope`, by water, by the seals, in the clearing or near K1's ambusher. The
 *  understory is decor only. Seeded from the journey's seed: every seed its own wood, each stable. */
/** THE GATES' WOOD as its own structure, applied at the very END of the build (leg 4's late list, as the Ronin's cemetery):
 *  no solid, decor or zone id anywhere moves — main's rule (journeyA3 pins them). Built from the leg-4 context: its ground
 *  carries every solid of legs 1–3 (the trunks keep LEG3.wood.gap from all of it; the assembly's trees and scrub stay). */
export function journeyGatesWood(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const route = (ctx.layout.paths.find((q) => q.id === 'thousand-gates')?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  // (the wood is laid out along the centred thousand-gates line; its KEEP-OUTS measure from every line the gates follow: the
  // route the torii stand on — thousand-gates and on along stream-bridge — and the paving, centred on her back gate)
  const bridgeRoute = (ctx.layout.paths.find((q) => q.id === 'stream-bridge')?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  const toriiLine = [...route, ...bridgeRoute.slice(1)];
  const gi = ctx.info.grid;
  const containAt = (x: number, z: number) => ctx.info.containD[Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)))];
  const sealTop = (x: number, z: number) => ctx.seals.reduce((m, b) => (Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) < 60 ? Math.max(m, b.max.y) : m), -Infinity);
  const centred = gatePathCentred(route, ctx.seals);
  gatesWood(P, ctx, centred, phys, containAt, sealTop, [toriiLine, [...centred, ...bridgeRoute.slice(1)]]);
  return P.out;
}
/** leg 3's enemy posts, for the gates' wood's sight rule (set by journeyLeg3, read by the late structure; keyed by the layout) */
export const GATES_WATCHERS = new WeakMap<object, { x: number; y: number; z: number }[]>();
/** the gates' wood on or off (one feature: off, the journey is as before it) */
export const GATES_WOOD_ON: { on: boolean; debug?: [number, number, string][] } = { on: true };
export function gatesWood(
  P: Parts,
  ctx: JourneyCtx,
  line: { x: number; z: number }[],
  phys: PhysicsWorld,
  containAt: (x: number, z: number) => number,
  sealTop: (x: number, z: number) => number,
  keepLines: { x: number; z: number }[][] = [line],
): { trees: number; maples: number; pines: number; under: number; scrub: number; stepped: number } {
  const W = LEG3.wood;
  const th = (x: number, z: number) => P.hf.height(x, z);
  // (the slope a plant stands on, from the FOUR vertices of its own terrain cell only — so no plant depends on a neighbouring
  // cell's ground: a late ground edit there leaves it as it was)
  const T = ctx.terrain;
  const cellRise = (x: number, z: number) => {
    const c = Math.max(0, Math.min(T.cols - 2, Math.floor((x - T.originX) / T.cellSize)));
    const r = Math.max(0, Math.min(T.rows - 2, Math.floor((z - T.originZ) / T.cellSize)));
    const h = (i: number, j: number) => T.heights[(r + j) * T.cols + c + i];
    return {
      x: Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / T.cellSize,
      z: Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / T.cellSize,
    };
  };
  const deg = (g: number) => (Math.atan(g) * 180) / Math.PI;
  // (a TREE's ground: the steepest true gradient in its cell, both axes combined)
  const slopeAt = (x: number, z: number) => (({ x: a, z: b }) => deg(Math.hypot(a, b)))(cellRise(x, z));
  // (the undergrowth's bank limit, decor only, as the approved wood drew it: the steeper of the cell's two axes)
  const bankAt = (x: number, z: number) => (({ x: a, z: b }) => deg(Math.max(a, b)))(cellRise(x, z));
  // (a seed per grid cell — the journey's seed and the cell — so a spot's draw never depends on another spot's outcome: a
  // late ground edit that changes one spot changes that spot alone, nothing downstream)
  let rng = new Rng(1);
  const cellRng = (pass: number, gx: number, gz: number) =>
    (rng = new Rng(((Math.imul(ctx.seed, 73856093) ^ Math.imul(Math.round(gx * 10) + pass * 7919, 19349663) ^ Math.imul(Math.round(gz * 10), 83492791)) >>> 0) || 1));
  const segDist = (x: number, z: number, pts: readonly { x: number; z: number }[]) => {
    let d = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
    }
    return d;
  };
  // (the layout distance — what grows where — and the keep-out distance: the nearest of the lines the gates follow)
  const dLine = (x: number, z: number) => segDist(x, z, line);
  const dKeep = (x: number, z: number) => Math.min(...keepLines.map((ln) => segDist(x, z, ln)));
  const C = LEG3.clearing;
  const reject: Record<string, number> = {};
  let at: [number, number] = [0, 0];
  const no = (why: string) => ((reject[why] = (reject[why] ?? 0) + 1), GATES_WOOD_ON.debug?.push([at[0], at[1], why]), false);
  const barred = (x: number, z: number, tall: boolean): string | null => {
    if (x > C.x0 - W.clearing && x < C.x1 + W.clearing && z > C.z0 - W.clearing && z < C.z1 + W.clearing) return 'clearing';
    if (tall && Math.hypot(x - LEG3.K1[0], z - LEG3.K1[1]) < W.k1) return 'K1';
    if (ctx.seals.some((b) => Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) < W.seal)) return 'seal';
    for (const st of ctx.layout.stops)
      for (const q of [st.pad, ...(st.annex ?? [])])
        if (q && x > q.x0 - W.stop && x < q.x1 + W.stop && z > q.z0 - W.stop && z < q.z1 + W.stop) return 'stop';
    for (const [dx, dz] of [[0, 0], [W.water, 0], [-W.water, 0], [0, W.water], [0, -W.water]]) if (phys.waterAt(x + dx, z + dz)) return 'water';
    return null;
  };
  const kept = (x: number, z: number, tall: boolean) => {
    const why = barred(x, z, tall);
    return why ? no(why) : true;
  };
  const xs = line.map((p) => p.x);
  const zs = line.map((p) => p.z);
  const far = Math.max(W.pine.d[1], W.maple.d[1]);
  const x0 = Math.min(...xs) - far;
  const x1 = Math.max(...xs) + far;
  const z0 = Math.min(...zs) - far;
  const z1 = Math.max(...zs) + far;
  // (the solids the trunks keep clear of: the leg's, the relief's rocks and the ground's own; the assembly's later rock pass is
  // cleared round each trunk)
  const solids: { box: Box3; tag?: string }[] = [...P.out.solids, ...ctx.ground.solids].map((q) => ({ box: q.box, tag: q.tag }));
  // (the stream bridge: the wood keeps off the OLD straight deck's wider box, so its trees are the same with either deck)
  const oldDeck = STREAM_DECK_ON.on ? oldStreamDeck((ctx.layout.paths.find((q) => q.id === 'stream-bridge')?.points ?? []).map(([x, y, z]) => ({ x, y, z })), phys, ctx.terrain) : null;
  if (oldDeck) solids.push({ box: oldDeck.box, tag: 'bridge' });
  const boxGap = (a: Box3, b: Box3) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
  // (a route's wash: its half-width + W.wash)
  const routes = ctx.layout.paths.map((p) => ({ pts: p.points.map(([x, , z]) => ({ x, z })), half: (p.width ?? 0) / 2 }));
  const onWash = (x: number, z: number, r: number) => routes.some((p) => segDist(x, z, p.pts) < p.half + W.wash + r);
  // (no trunk on a sight line between a leg-3 enemy within W.sight m and the gates' road: eye → shin / chest / head every 2 m,
  // and the road's eye → its chest — the archers' and ambushers' sight over the road as it was)
  const watchers = (GATES_WATCHERS.get(ctx.layout) ?? []).filter((w) => keepLines[0].some((q) => Math.hypot(q.x - w.x, q.z - w.z) <= W.sight));
  const sights: { ax: number; ay: number; az: number; bx: number; by: number; bz: number }[] = [];
  for (const w of watchers) {
    const ln = keepLines[0];
    for (let i = 1; i < ln.length; i++) {
      const a = ln[i - 1];
      const b = ln[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let u = 0; u < L; u += 2) {
        const x = a.x + ((b.x - a.x) * u) / L;
        const z = a.z + ((b.z - a.z) * u) / L;
        if (Math.hypot(x - w.x, z - w.z) > W.sight) continue;
        const gy = th(x, z);
        for (const hgt of [0.3, 1.2, 1.7]) sights.push({ ax: w.x, ay: w.y + 1.6, az: w.z, bx: x, by: gy + hgt, bz: z });
        sights.push({ ax: x, ay: gy + 1.7, az: z, bx: w.x, by: w.y + 1.2, bz: w.z });
      }
    }
  }
  const blocksSight = (x: number, z: number, r: number, top: number) =>
    sights.some((q) => {
      const dx = q.bx - q.ax;
      const dz = q.bz - q.az;
      const t = Math.max(0, Math.min(1, ((x - q.ax) * dx + (z - q.az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - q.ax - t * dx, z - q.az - t * dz) < r + 0.1 && q.ay + (q.by - q.ay) * t < top + 0.05;
    });
  const out = { trees: 0, maples: 0, pines: 0, under: 0, scrub: 0, stepped: 0 };
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const trunkBox = (x: number, z: number, r: number) => {
    const y = th(x, z);
    return box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r);
  };
  // (the gates' rule for a standing top: none within 30 m of a containment line whose top is < 8.2 m over it)
  const perch = (x: number, z: number) => containAt(x, z) <= 30 + 3 && sealTop(x, z) - (th(x, z) + TRUNK_COLUMN_HEIGHT) < 8.2 + 0.3;
  // 1. THE WOOD AS DRAWN (the user's approved v3): one jittered spot per grid cell; a bank that refuses a tree by the perch or
  // slope rule gets TALL SCRUB instead — decor, no collider, no perch — so the tunnel's near banks read as wood where a trunk
  // may not stand (the captain's (b), World Art 2's open near bank)
  type Tree = { x: number; z: number; r: number; kind: 'maple' | 'pine'; scale: number; seed: number; yaw: number };
  type Scrub = { x: number; z: number; yaw: number; scale: number };
  const drawn: ({ tree: Tree } | { scrub: Scrub })[] = [];
  const boxes: Box3[] = [];
  const drawScrub = (x: number, z: number) => {
    if (bankAt(x, z) <= 45 && dKeep(x, z) >= W.maple.d[0]) drawn.push({ scrub: { x, z, yaw: r3(rng.range(0, Math.PI * 2)), scale: r3(rng.range(W.scrub[0], W.scrub[1])) } });
  };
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
      if (slopeAt(x, z) > W.slope) { no('slope'); drawScrub(x, z); continue; }
      const kind = maple ? 'maple' : 'pine';
      const R = maple ? W.maple.scale : W.pine.scale;
      const scale = r3(rng.range(R[0], R[1]));
      const seed = rng.int(1, 1 << 30);
      const r = trunkBaseRadius(kind, scale, seed) as number;
      if (perch(x, z)) { no('containment'); drawScrub(x, z); continue; }
      const box = trunkBox(x, z, r);
      if (![...solids.map((q) => q.box), ...boxes].every((o) => boxGap(box, o) >= TREE.minGap)) { no('gap'); continue; }
      boxes.push(box);
      drawn.push({ tree: { x, z, r, kind, scale, seed, yaw: r3(rng.range(0, Math.PI * 2)) } });
    }
  // 2. THE CLEARANCES (Sol's and the lead's, #482): a drawn tree that keeps them all stands where it was drawn. One that breaks
  // one steps to the nearest spot within W.step m that keeps them — the same tree, never into another's clearance — and is
  // dropped where there is none, so the approved wood changes by those trees alone
  const trees = drawn.flatMap((q) => ('tree' in q ? [q.tree] : []));
  const stands: (Box3 | null)[] = [...boxes];
  const breaks = (i: number, x: number, z: number): string | null => {
    const { r } = trees[i];
    const box = trunkBox(x, z, r);
    if (dKeep(x, z) < W.maple.d[0]) return 'line';
    if (containAt(x, z) < W.rim + r) return 'rim';
    if (onWash(x, z, r)) return 'wash';
    if (solids.some((o) => boxGap(box, o.box) < (o.tag === 'torii-post' ? W.post : W.gap)) || stands.some((o, j) => j !== i && o && boxGap(box, o) < W.gap)) return 'gap';
    return blocksSight(x, z, r, box.max.y) ? 'sight' : null;
  };
  const stepTo = (i: number): { x: number; z: number } | null => {
    const t = trees[i];
    const band = W[t.kind].d;
    for (let m = 0.25; m <= W.step + 1e-9; m += 0.25)
      for (let k = 0; k < 24; k++) {
        const x = r3(t.x + m * Math.cos((k * Math.PI) / 12));
        const z = r3(t.z + m * Math.sin((k * Math.PI) / 12));
        const d = dLine(x, z);
        if (d >= band[0] && d <= band[1] && !barred(x, z, true) && slopeAt(x, z) <= W.slope && !perch(x, z) && !breaks(i, x, z)) return { x, z };
      }
    return null;
  };
  trees.forEach((t, i) => {
    at = [t.x, t.z];
    const why = breaks(i, t.x, t.z);
    if (!why) return;
    no(why);
    const to = stepTo(i);
    stands[i] = to && trunkBox(to.x, to.z, t.r);
    if (to) Object.assign(t, to), out.stepped++;
  });
  let n = 0;
  for (const q of drawn) {
    if ('scrub' in q) {
      const { x, z, yaw, scale } = q.scrub;
      P.decor('maple', x, z, { y: th(x, z), yaw, scale, tag: 'shrub' });
      out.scrub++;
      continue;
    }
    const box = stands[n++];
    if (!box) continue;
    const { x, z, r, kind, scale, seed, yaw } = q.tree;
    P.decor(kind, x, z, { y: th(x, z), scale, seed, yaw, tag: 'gates-wood' });
    P.solid(box, 'wood', { tag: 'trunk', shape: 'cylinder' }).climbable = false;
    // (the assembly's trees and scrub stay — the gap is kept to their trunks above; only its later rock pass is cleared round it)
    const c = r + W.gap + 0.5;
    P.clear(x - c, z - c, x + c, z + c, { trees: false, undergrowth: false, zones: false, rocks: true });
    out.trees++;
    if (kind === 'maple') out.maples++;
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
      if (d < W.under.d[0] || d > W.under.d[1] || dKeep(x, z) < W.under.d[0] || !kept(x, z, pick < 0.55) || bankAt(x, z) > 45) continue;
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
