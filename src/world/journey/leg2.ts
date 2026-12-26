// THE JOURNEY, LEG 2 — the structures on the terrain coder's leg 2 ground (`ascentJourneyDraft()`, LEG2_FEATURES):
// forest (the pond camp, the forest gate, the ford's stepping stones, the ambush on the far bank) → the hamlet (six houses,
// the barn, the mill on the brook, the well, the brook bridge, the shrine at its gate) → the road north (two farmsteads,
// the heavy's bend) → the washed-out cliff road (the gap: the stubs and the runnable face) → the spur stair, its shrine
// (A2's approach shrine on the journey layout) and the court bridge. The lead's plan + rulings (PLAN-leg2.md, 2026-12-19).
// Frame as everywhere: +Y up, −X is EAST. Geometry that follows the ground is DERIVED from the layout and the terrain
// (the gap's lips, the court bridge, the brook bridge, the spur), so the terrain coder's next cut moves it with the road.
import type { Level } from '../../core/contract';
import { CAMPFIRES_OPEN } from './campfiresOn';
import { box3, yawOf, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TORII, toriiScale } from '../ascent/kit';
import { VISION, SHRINE } from '../shrines';
import { Parts, type Door } from './kit';
import { GAP_DEFAULT, type JourneyCtx, type LegStructures } from './types';

type XZ = [number, number];
/** Leg 2's road, in walking order (the terrain coder's LEG2_ROAD ids). */
export const LEG2_ROAD_IDS = ['forest-road', 'ford', 'forest-road-2', 'forest-flight-1', 'forest-road-3', 'forest-flight-2', 'village-road', 'north-road', 'cliff-road', 'spur', 'spur-top', 'court-approach'];

/** Leg 2's fixed places (the approved plan; the lead's rulings of 2026-12-19). */
export const LEG2 = {
  groupBase: 200,
  hamlet: { yard: { x0: 8, z0: 88, x1: 48, z1: 116 }, y: 23.5 },
  /** The lead's approved spots (both within 2.5 m of the road's edge). */
  // (the Spur shrine — a NAMED MOVE with her front gate centred: (−22, 189.5) → (−26, 190), facing the way on up the axis.
  // The river torii stands on the gate's axis at (−20, 192); the approach now jogs onto the axis by z 191 to pass centred
  // between its posts, and runs east at z 187.5 where the shrine's first new spot (−24.5, 188.5) stood. (−26, 190): the
  // nearest spot passing every resume rule (open ground ≥ 3 m from any solid: 3.84 m), 0.5–2.5 m off the road's edge
  // (0.70) and within the shrine's 4 m reach of its centre (2.50: a walker arms it), seen from the spur stair's top, ≥ 25 m
  // from her gate (26.7), on the approach's west side, inside the jog's second turn)
  shrines: { hamlet: { name: 'Hamlet shrine', x: 11.5, z: 80.5, toward: [18, 86] as XZ }, spur: { name: 'Spur shrine', x: -26, z: 190, toward: [-20, 199] as XZ } },
  /** The spur as one axis-aligned leg (the terrain coder's next leg 2 commit) — used until the layout's spur is one. */
  spur: { x: -30.5, z0: 175, z1: 184, y0: 24.4, y1: 29.5, width: 3.6 },
  ford: { from: [-18, 31] as XZ, to: [-10, 50] as XZ, upstream: 3 },
  /** J1: the bait on the road past the ford, the trigger on the far bank's fight ground, the two hides ahead of it. */
  /** J1 (group 201, by the ford before the Hamlet shrine): the visible guard (2002) and ONE hidden blade (2003) — the lead's
   *  ruling on the enemies coder's measure (the full group cost a median 3 pips of 5; guard + 2003: median 2, 0 deaths, 2003
   *  rising almost straight ahead of a player fighting the guard). The second ambusher (2004, the hide at (−5, 66.5)) is
   *  REMOVED and its id RETIRED; its tall grass stays as scenery (`hides` keeps both; `ambushers` names the hides still held). */
  J1: { ground: [2, 62.4] as XZ, bait: [-5.5, 55.5] as XZ, at: [-1.5, 57] as XZ, radius: 3.5, hides: [[6.5, 64], [-5, 66.5]] as XZ[], ambushers: [0] },
  fights: { J2: [29.4, 103.4], J3: [-8, 145], F0: [-66.6, -53.5] } as Record<string, XZ>,
  /** The court's entrance gate and keep-out (the world coder, A2 in pad terms: gate x +5…+9 on the south edge; wards
   *  0.4 m outside the fort box; ≥ 1.5 m outside the ward line). */
  /** her FRONT GATE, centred (the user: "front gate centred"; the world coder's `rn/world-empress-front`): the opening x −22 …
   *  −18 on the journey (u 15 … 19 of her pad, x0 −37; today's layout keeps u 5 … 9). */
  court: { gateX: [15, 19] as XZ, keepOut: 1.9 },
  /** her approach on the gate's axis: x = the gate's centre; the lead-in ends on the axis at `axisFrom` — south of the
   *  river torii (z 192: the path passes centred between its posts — World Art's finding, the captain's ask) and of the
   *  river's wet stretch (the court bridge stands on the axis); the drawn approach is `approachWidth` wide */
  approach: { axisFrom: 191, approachWidth: 2.6 },
  /** The ambush's fairness (the lead): every hide ≥ 6 m from every point of the trigger, the trigger ≥ 6 m from water. */
  ambushClear: 6,
} as const;

export function journeyLeg2(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 2, LEG2.groupBase);
  const gap = ctx.gap ?? GAP_DEFAULT;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const path = (id: string) => ctx.layout.paths.find((p) => p.id === id);
  const ptsRoute = (id: string): Vec3[] => (path(id)?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  // HER APPROACH ON THE FRONT GATE's AXIS: `spur-top`'s last leg curves onto the axis before the river (tangent to the old leg
  // where it leaves it, along +z where it meets the axis) and `court-approach` runs straight up the axis to her gate: only
  // the drawn and walked line moves (each point's height the route's own at that z; no grade change)
  const centred = approachCentred(ptsRoute('spur-top'), ptsRoute('court-approach'));
  const pts = (id: string): Vec3[] => (id === 'spur-top' && centred ? centred.spurTop : id === 'court-approach' && centred ? centred.approach : ptsRoute(id));
  const spurPath = path('spur');
  const spurAxis = spurPath && spurPath.points.length === 2 && spurPath.points[0][0] === spurPath.points[1][0];
  const S = spurAxis ? { x: spurPath!.points[0][0], z0: spurPath!.points[0][2], z1: spurPath!.points[1][2], y0: spurPath!.points[0][1], y1: spurPath!.points[1][1], width: spurPath!.width } : LEG2.spur;

  // the walked line: the layout's leg 2 road, the spur replaced by its axis-aligned stair
  const road: Vec3[] = [];
  for (const id of LEG2_ROAD_IDS) {
    const q = id === 'spur' ? [{ x: S.x, y: S.y0, z: S.z0 }, { x: S.x, y: S.y1, z: S.z1 }] : pts(id);
    for (const v of q) if (!road.length || Math.hypot(road[road.length - 1].x - v.x, road[road.length - 1].z - v.z) > 0.05) road.push(v);
  }
  P.out.checks.road = road;

  // ------------------------------------------------------------------------------------------------ the forest
  torii(P, -29.8, -11.5, yawOf({ x: 1, y: 0, z: 13.5 }), toriiScale(3.6));
  // the pond camp by the falls (the terrain coder's 16 × 14 m pad, x −76…−60, z −60…−46): a fisherman's hut at the pad's
  // west end (3.3 m deep, x −76…−72.7: the pad's level area ends a 2 m cell inside its rect), a fire, two blades resting (F0: a stealth lesson) on the 12 × 12 m square beside it
  P.house('pond-hut', 'storehouse', -74.35, -52.5, 6, 3.3, 3.6, '+x');
  P.decor('campfire', -66.5, -52.5, { scale: 1 });
  P.out.squads.push({
    key: 'F0',
    members: [
      { kind: 'ninja', class: 'blade', pos: feet(th, -65.3, -51.3), yaw: yawOf({ x: -1.2, y: 0, z: -1.2 }), rest: 'sit' },
      { kind: 'ninja', class: 'blade', pos: feet(th, -65.3, -53.7), yaw: yawOf({ x: -1.2, y: 0, z: 1.2 }), rest: 'sit' },
    ],
  });
  fightGround(P, 'F0', LEG2.fights.F0, false, true);
  // the ford's stepping stones: 3 m upstream of the road, every 1.9 m while wet, one more on each bank
  {
    const [ax, az] = LEG2.ford.from;
    const [bx, bz] = LEG2.ford.to;
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const ox = -uz * LEG2.ford.upstream;
    const oz = ux * LEG2.ford.upstream;
    const spots: { x: number; z: number; w: ReturnType<PhysicsWorld['waterAt']> }[] = [];
    for (let s = -7.6; s <= L + 7.6; s += 1.9) spots.push({ x: ax + ux * s + ox, z: az + uz * s + oz, w: phys.waterAt(ax + ux * s + ox, az + uz * s + oz) });
    const wet = spots.map((p) => !!p.w);
    const first = wet.indexOf(true);
    const last = wet.lastIndexOf(true);
    // (each end stone on dry ground: the line runs on until a spot is dry)
    const boxes = [];
    if (first >= 0) {
      const surf = Math.max(...spots.filter((p) => p.w).map((p) => p.w!.surfaceY));
      for (let k = Math.max(0, first - 1); k <= Math.min(spots.length - 1, last + 1); k++) {
        const p = spots[k];
        const r = 0.6;
        const g = P.range(p.x - r, p.z - r, p.x + r, p.z + r);
        boxes.push(P.solid(box3(p.x - r, g.min - 0.4, p.z - r, p.x + r, Math.max(surf + 0.25, g.max + 0.15), p.z + r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `ford-stone-${k}` }).box);
      }
    }
    P.out.checks.stones.push({ name: 'the ford stones', boxes });
  }
  // J1, THE FORD AMBUSH (the lead's conditions): the bait stands on the road past the far bank, facing up the road (seen
  // from the near bank and the ford, not watching it); the trigger lies on the far bank's fight ground ≥ 6 m from the
  // water; the two hides are AHEAD of it in tall grass, each ≥ 6 m from every point of the trigger (with the AI's 0.8 s
  // no-strike after the spring, ≥ 1.0 s on their feet before a strike can land)
  {
    const J = LEG2.J1;
    fightGround(P, 'J1', J.ground, true);
    const at = feet(th, J.at[0], J.at[1]);
    for (const [x, z] of J.hides) {
      const g = P.range(x - 1.5, z - 1.5, x + 1.5, z + 1.5);
      P.out.zones.push({ kind: 'grass', box: box3(x - 1.5, g.min - 0.05, z - 1.5, x + 1.5, g.max + 1.2, z + 1.5), tag: 'ambush-grass' });
      for (const [dx, dz] of [[-0.8, -0.6], [0.7, -0.5], [0, 0.8]]) P.decor('grass', x + dx, z + dz, { scale: 1.5, tag: 'tall' });
    }
    P.out.squads.push({
      key: 'J1',
      members: [
        { kind: 'ninja', class: 'blade', pos: feet(th, J.bait[0], J.bait[1]), yaw: yawOf({ x: 3, y: 0, z: 5 }) },
        ...J.ambushers.map((i) => J.hides[i]).map(([x, z]) => ({ kind: 'ninja' as const, class: 'blade' as const, pos: feet(th, x, z), yaw: yawOf({ x: at.x - x, y: 0, z: at.z - z }), ambush: { at, radius: J.radius } })),
      ],
    });
  }

  // ------------------------------------------------------------------------------------------------ the hamlet
  const Y = LEG2.hamlet.yard;
  P.clear(Y.x0, Y.z0 - 2, Y.x1, Y.z1 + 2, { trees: true, undergrowth: true, zones: false });
  // the east row along the lane (the roof line: eaves 0.55 m apart, H1's eave 4.1 m over the ground — a jump-grab)
  P.house('H1', 'teahouse', 14, 94, 7, 6, 3.7, '+x');
  P.house('H2', 'farm-thatch', 17, 103.5, 7.5, 6, 3.65, '+x');
  P.house('H3', 'farm-tile', 22.5, 113.5, 8, 6, 3.8, '+x');
  P.house('H4', 'lodging', 39, 93, 10, 7, 5.6, '-x');
  P.house('H5', 'storehouse', 43, 107, 11, 6, 4.2, '-x'); // the barn
  P.house('H6', 'bell-tower', 28.5, 91, 4.5, 4.5, 7, '-z');
  const mill = P.house('M', 'farm-thatch', 12.5, 115, 7.5, 6, 3.65, '-z');
  P.out.checks.roofLines.push({ name: 'the east roof line', houses: ['H1', 'H2', 'H3'], archerOn: 'H3' }, { name: "the mill's roof", houses: ['M', 'H3'] });
  // the mill's wheel in the brook's 1.8 m drop (x 9.5 → 8, z 121), axle along x, its paddles in the lower pool (21.4)
  P.solid(box3(8.57, 21.4 - 0.49, 119.6, 9.43, 21.4 - 0.49 + 3.8, 123.4), 'wood', { tag: 'waterwheel', group: mill.group, key: 'mill-wheel' });
  P.solid(box3(20.65, LEG2.hamlet.y - 0.3, 95.65, 22.35, LEG2.hamlet.y + 2.55, 97.35), 'stone', { tag: 'well', key: 'well' });
  fence(P, 8.2, 100, 8.37, 107, 1.12); // above the paddies' top terrace
  fence(P, 26, 117.5, 32, 117.67, 1.0); // along the brook bank
  fence(P, 47.8, 90, 47.97, 100, 1.12); // the yard's west edge
  // the lane's plank bridge over the mill brook (derived: where the lane is wet, + 1.75 m of dry bearing each end)
  crossingDeck(P, phys, 'brook-bridge', pts('village-road'), 3.6);
  for (const [x, z] of [[18.6, 91], [33.9, 96], [33.6, 117]] as XZ[]) P.decor('stoneLantern', x, z, { tag: 'village-lamp' }); // (standing at grade: the hanging lantern model has no post or bracket — the captain's review)
  P.decor('fence', 13, 98.7, { yaw: 0.2, tag: 'laundry' });
  P.decor('fence', 17.6, 110.4, { yaw: Math.PI / 2, tag: 'laundry' });
  if (CAMPFIRES_OPEN.on) {
    // (out in the hamlet square, ≥ 5.2 m from the lodging eave and ≥ 6.7 m from the storehouse, cleared of shrubs, with seat stones)
    P.clear(29.0, 98.5, 38.0, 107.5, { trees: true, undergrowth: true, zones: true });
    P.decor('campfire', 33.5, 103.0, { scale: 0.9 });
    for (const [sx, sz, syaw] of [[32.0, 102.4, 0.5], [35.2, 102.5, 2.1], [33.2, 104.5, 1.3]] as [number, number, number][])
      P.decor('rock', sx, sz, { scale: 0.48, yaw: syaw, tag: 'seat-stone' });
  } else P.decor('campfire', 36.5, 102.5, { scale: 0.9 });
  shrine(P, th, LEG2.shrines.hamlet);
  // J2: a patrol round the square's north half, a guard at the brook bridge, one resting by the fire, and the archer on
  // H3's ridge (the end of the east roof line) watching the square and the paddies' top terrace
  const ridge = P.ridge(P.out.checks.buildings.find((b) => b.name === 'H3')!);
  fightGround(P, 'J2', LEG2.fights.J2);
  P.out.squads.push({
    key: 'J2',
    members: [
      // (2005 EXPLICIT: J1's retired 2004 stays unused — every id after it keeps its own; Sol's rule for a retired id)
      { id: 2005, kind: 'ninja', class: 'blade', pos: feet(th, 28, 106), yaw: Math.PI / 2, patrol: [feet(th, 28, 106), feet(th, 37, 106), feet(th, 37, 113), feet(th, 28, 113)] },
      { kind: 'ninja', class: 'blade', pos: feet(th, 35, 116.2), yaw: Math.PI },
      CAMPFIRES_OPEN.on ? { kind: 'ninja', class: 'blade', pos: feet(th, 35.2, 102.5), yaw: yawOf({ x: 33.5 - 35.2, y: 0, z: 103.0 - 102.5 }), rest: 'sit' } : { kind: 'ninja', class: 'blade', pos: feet(th, 37.8, 101.8), yaw: yawOf({ x: 36.5 - 37.8, y: 0, z: 102.5 - 101.8 }), rest: 'sit' },
      { kind: 'ninja', class: 'archer', pos: { x: ridge.x, y: ridge.y, z: ridge.z }, yaw: yawOf({ x: 30 - ridge.x, y: 0, z: 104 - ridge.z }), watch: [feet(th, 30, 104), feet(th, 2, 106)] },
    ],
  });

  // ------------------------------------------------------------------------------------------- the road north
  // two farmsteads on the river-terrace side (the lead: no bare 70 m before the gap), off J3's ground and sight line and
  // > 15 m from the hamlet's archer; the second with a tall-grass patch toward J3 (a stealth approach)
  P.house('farmstead A', 'farm-thatch', 8, 131, 7.5, 6, 3.6, '+z');
  P.house('farmstead B', 'farm-tile', -7.5, 134.5, 8, 6, 3.7, '+z');
  {
    const r = { x0: -3, z0: 133, x1: 3, z1: 139 };
    const g = P.range(r.x0, r.z0, r.x1, r.z1);
    P.out.zones.push({ kind: 'grass', box: box3(r.x0, g.min - 0.05, r.z0, r.x1, g.max + 1.2, r.z1), tag: 'tall-grass' });
    for (let x = r.x0 + 0.8; x < r.x1; x += 1.6) for (let z = r.z0 + 0.8; z < r.z1; z += 1.6) P.decor('grass', x, z, { scale: 1.5, tag: 'tall' });
  }
  fightGround(P, 'J3', LEG2.fights.J3);
  P.out.squads.push({
    key: 'J3',
    members: [
      { kind: 'ninja', class: 'heavy', pos: feet(th, -8, 144.5), yaw: Math.PI / 2 },
      { kind: 'ninja', class: 'blade', pos: feet(th, -11, 146.5), yaw: Math.PI / 2 },
    ],
  });
  for (const [x, z] of [[2, 139.6], [-14, 148.6]] as XZ[]) P.decor('stoneLantern', x, z, { scale: 1 });

  // ----------------------------------------------------------------------------------- the washed-out cliff road
  {
    const lips = gapLips(th, pts('cliff-road'));
    if (lips) {
      const ground = Math.hypot(lips.north.x - lips.south.x, lips.north.z - lips.south.z);
      const over = Math.max(0, (ground - gap.length) / 2);
      const stub = 5;
      const top = lips.road + 0.03;
      const s = P.solid(box3(lips.south.x - 1.4, top - 0.47, lips.south.z + over - stub, lips.south.x + 1.4, top, lips.south.z + over), 'wood', { tag: 'broken-bridge', key: 'gap-stub-south' });
      const n = P.solid(box3(lips.north.x - 1.4, top - 0.47, lips.north.z - over, lips.north.x + 1.4, top, lips.north.z - over + stub), 'wood', { tag: 'broken-bridge', key: 'gap-stub-north' });
      for (const [b, zEnd] of [[s.box, s.box.max.z - 0.3], [n.box, n.box.min.z + 0.3]] as [typeof s.box, number][]) {
        const g = P.range(b.min.x, zEnd - 0.3, b.max.x, zEnd + 0.3);
        if (b.min.y - g.min > 0.3) P.solid(box3(b.min.x, g.min - 0.3, zEnd - 0.3, b.max.x, b.min.y, zEnd + 0.3), 'wood', { tag: 'porch', key: 'gap-post' });
      }
      // THE FLAG LINE over the gap: the snapped bridge's HANDLINE, its two ends LYING ON two SNAPPED STUMPS (the player
      // report: a 1 m line hung in mid-air over the middle of the gap). Sol's reviews:
      //  - 1.6 m posts snagged a short landing at the north lip and were a perch for a reverse wall kick at the south, so each
      //    stump's top stands UNDER THE PLAYER's STEP HEIGHT (MOVE.stepHeight 0.4: deck + 0.3), on its stub's corner AWAY
      //    FROM THE FACE (out of the wall run): a body steps over it or stands on it as on the deck;
      //  - a cord ending 0.4 m over its stump still floated: each END SITS ON ITS STUMP's TOP (the support check: ≤ 0.1 m),
      //    and the cord sags low across the gap as a broken bridge's handline does.
      // The stumps stand AT THE LIPS (their faces 0.05 m back), so the cord's first pennant (0.52 m out, hanging 0.3–0.6 m
      // under the cord) hangs over the gap, not into the stub's planks.
      const stumpH = 0.3;
      const stumps = [
        { x: s.box.max.x - 0.2, z: s.box.max.z - 0.2 },
        { x: n.box.max.x - 0.2, z: n.box.min.z + 0.2 },
      ];
      for (const q of stumps) P.solid(box3(q.x - 0.15, top - 0.47, q.z - 0.15, q.x + 0.15, top + stumpH, q.z + 0.15), 'wood', { tag: 'broken-bridge-post' });
      const [pa, pb] = stumps;
      P.decor('routeMarker', (pa.x + pb.x) / 2, (pa.z + pb.z) / 2, { y: top + stumpH, yaw: Math.atan2(pb.x - pa.x, pb.z - pa.z), scale: Math.hypot(pb.x - pa.x, pb.z - pa.z), tag: 'flags' });
      let face: typeof s.box | undefined;
      if (gap.face) {
        // THE RUNNABLE FACE (WALL_RUN_DESIGN.face): a straight `run-rock` box on the gap's east side, parallel to the run,
        // 1.4 m thick, its road-side face 0.3 m clear of the north stub, from 2 m before the near stub's end to 2 m past
        // the far stub's start, its top 3.9 m over the road (≥ 3.7); World Art's wall-run cue low on its road side
        const x1 = Math.min(s.box.min.x, n.box.min.x) - 0.3;
        const x0 = x1 - 1.4;
        const z0 = s.box.max.z - 2;
        const z1 = n.box.min.z + 2;
        const g = P.range(x0, z0, x1, z1);
        face = P.solid(box3(x0, g.min - 0.6, z0, x1, lips.road + 3.9, z1), 'rock', { tag: 'run-rock', key: 'gap-face' }).box;
        P.decor('routeMarker', x1 + 0.05, (s.box.max.z + n.box.min.z) / 2, { y: lips.road + 0.6, yaw: Math.PI / 2, tag: 'banner' });
      }
      P.out.checks.gap = { south: s.box, north: n.box, face, road: lips.road, length: n.box.min.z - s.box.max.z };
    }
  }

  // ---------------------------------------------------------------------------------- the spur and the approach
  {
    // (the torii at the stair's TOP: at its foot a post stood by the gap face's run-out)
    torii(P, S.x, S.z1 + 1.5, 0, toriiScale(S.width));
    const steps = Math.ceil((S.y1 - S.y0) / 0.18);
    const hw = S.width / 2 + 1;
    for (let i = 0; i < steps; i++) {
      const z0 = S.z0 + ((S.z1 - S.z0) * i) / steps;
      const z1 = S.z0 + ((S.z1 - S.z0) * (i + 1)) / steps;
      const top = S.y0 + ((S.y1 - S.y0) * (i + 1)) / steps;
      const g = P.range(S.x - hw, z0, S.x + hw, z1);
      P.solid(box3(S.x - hw, Math.min(g.min, top) - 0.6, z0, S.x + hw, Math.round(top * 1000) / 1000, z1), 'stone', { tag: 'temple-step', key: `spur-step-${i}` });
    }
    P.clear(S.x - hw - 1, S.z0 - 3, S.x + hw + 1, S.z1 + 1);
    P.out.paths.push({ id: 'spur-stair', points: [{ x: S.x, y: S.y0, z: S.z0 }, { x: S.x, y: S.y1, z: S.z1 }], width: S.width, surface: 'stairs', main: true });
  }
  if (centred) {
    P.out.paths.push({ id: 'spur-top', points: centred.spurTop, width: path('spur-top')!.width, surface: 'earth', main: true });
    P.out.paths.push({ id: 'court-approach', points: centred.approach, width: LEG2.approach.approachWidth, surface: 'earth', main: true });
  }
  shrine(P, th, LEG2.shrines.spur);
  // the court: its fort box (A2's pad), its gate, the Empress and her guards at their posts (the layout's)
  const a2 = ctx.layout.stops.find((s) => s.id === 'A2' && s.pad);
  if (a2?.pad) {
    const pad = a2.pad;
    const posts: { x: number; y: number; z: number; reach: number }[] = [{ x: a2.centre[0], y: a2.y, z: a2.centre[1], reach: VISION.boss + SHRINE.reachPlus }];
    for (const g of ctx.layout.groups) if (g.stop === 'A2') g.members.forEach(() => posts.push({ x: g.at[0], y: a2.y, z: g.at[1], reach: VISION.heavy + SHRINE.reachPlus }));
    P.out.checks.court = { box: box3(pad.x0, a2.y - 3, pad.z0, pad.x1, a2.y + 14, pad.z1), gate: { x: pad.x0 + (LEG2.court.gateX[0] + LEG2.court.gateX[1]) / 2, z: pad.z0 }, posts };
    // the court bridge (derived: where the approach is wet, + 1.75 m of dry bearing), its north end ≥ 0.6 m outside the
    // keep-out (the ward line + 1.5 m)
    crossingDeck(P, phys, 'court-bridge', pts('court-approach'), 4, pad.z0 - LEG2.court.keepOut - 0.6);
  } else crossingDeck(P, phys, 'court-bridge', pts('court-approach'), 4);

  // NO TREE AGAINST ANYTHING WE BUILT: trunks within 2 m of any of our solids go (a trunk's edge then stands ≥ 1 m off)
  for (const q of P.out.solids) if (q.tag !== 'torii-post') P.clear(q.box.min.x - 2, q.box.min.z - 2, q.box.max.x + 2, q.box.max.z + 2, { trees: true, undergrowth: false, zones: false });

  // ------------------------------------------------------------------------------- checkpoints and debug starts
  for (const [x, z, name] of [[-29.5, -10, 'forest gate'], [-18.5, 30.5, 'ford'], [-27.5, 153, 'cliff road']] as [number, number, string][]) P.out.checkpoints.push({ pos: feet(th, x, z), name });
  for (const [id, name, x, z, yaw] of [
    ['leg2-forest', 'Leg 2: the forest gate', -29.5, -10, 0.07],
    ['leg2-ford', 'Leg 2: the ford', -18.5, 30, 0.4],
    ['leg2-hamlet', 'Leg 2: the hamlet gate', 12.5, 78.5, 0.56],
    ['leg2-cliff', 'Leg 2: the cliff road', -27.5, 153, -0.46],
    ['leg2-spur', 'Leg 2: the spur top', S.x, S.z1 + 2, 0.6],
  ] as [string, string, number, number, number][])
    P.out.sections.push({ id, name, pos: feet(th, x, z), yaw, skip: 1 });
  return P.out;
}

/** THE RUN FACE AT THE LEAP, its top over the road (m). The user, 2026-12-26: "this wall needs to be a touch taller, its hard to wall run and I often end up climbing it
 *  accidentally". The leg builds it 3.9 m high, and its hands' reach (body 1.8 + 0.45) took hold of that edge as soon as his feet were 1.65 m up: a plain jump lifts them 2.2,
 *  and the run lifts him on. `leapFace.test.ts` counts the grabs */
export const LEAP_FACE_TOP = 5.4;
/** Raises it, late in the build (`buildJourney`, after everything that plants or clears): its id, foot, length and faces kept: nothing is planted, cleared or numbered by its new height. */
export function raiseLeapFace(level: Level, leg2?: LegStructures): void {
  const gap = leg2?.checks.gap;
  if (!gap?.face) return;
  const F = gap.face;
  const same = (b: Box3) => b.min.x === F.min.x && b.min.z === F.min.z && b.max.x === F.max.x && b.max.z === F.max.z;
  const wall = level.solids.find((s) => s.leg === 2 && s.tag === 'run-rock' && same(s.box));
  if (!wall) throw new Error('the run face at the leap is not where its leg built it');
  const top = Math.round((gap.road + LEAP_FACE_TOP) * 1000) / 1000;
  const raised = (b: Box3): Box3 => ({ min: { ...b.min }, max: { ...b.max, y: top } });
  // (the level's wall, and the leg's own record of it: `journeyFaces.test.ts` holds the one against the other)
  leg2!.solids = leg2!.solids.map((s) => (s.tag === 'run-rock' && same(s.box) ? { ...s, box: raised(s.box) } : s));
  wall.box = raised(wall.box);
  gap.face = raised(F);
}

export const feet = (th: (x: number, z: number) => number, x: number, z: number): Vec3 => ({ x, y: Math.round(th(x, z) * 1000) / 1000, z });

/** The ground lips of a washed-out stretch along a path: the last point at road height before the drop, the first after. */
export function gapLips(th: (x: number, z: number) => number, path: Vec3[]): { south: { x: number; z: number }; north: { x: number; z: number }; road: number } | null {
  if (path.length < 2) return null;
  const road = path[0].y;
  const s: { x: number; z: number; h: number }[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k];
    const b = path[k + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < L; t += 0.1) s.push({ x: a.x + ((b.x - a.x) * t) / L, z: a.z + ((b.z - a.z) * t) / L, h: th(a.x + ((b.x - a.x) * t) / L, a.z + ((b.z - a.z) * t) / L) });
  }
  const low = s.findIndex((p) => p.h < road - 0.1);
  if (low <= 0) return null;
  const back = s.findIndex((p, i) => i > low && p.h >= road - 0.1);
  if (back < 0) return null;
  return { south: { x: s[low - 1].x, z: s[low - 1].z }, north: { x: s[back].x, z: s[back].z }, road };
}

/** A plank deck where a path crosses water: from 1.75 m before its first wet point to 1.75 m past its last (≥ 0.75 m of
 *  bearing + 0.5 m clear + margin), along z, centred on the path; its top a step above the higher bank; `zMax` caps it. */
export function crossingDeck(P: Parts, phys: PhysicsWorld, name: string, path: Vec3[], width: number, zMax = Infinity): void {
  const s: { x: number; z: number; wet: boolean }[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k];
    const b = path[k + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < L; t += 0.25) {
      const x = a.x + ((b.x - a.x) * t) / L;
      const z = a.z + ((b.z - a.z) * t) / L;
      s.push({ x, z, wet: !!phys.waterAt(x, z) });
    }
  }
  const i0 = s.findIndex((p) => p.wet);
  if (i0 < 0) return;
  let i1 = i0;
  while (i1 + 1 < s.length && s.slice(i1 + 1, i1 + 9).some((p) => p.wet)) i1++;
  const wet = s.slice(i0, i1 + 1);
  // (a road crossing on the diagonal: the deck along z, wide enough for the wet stretch's x-span + 1.2 m each side)
  const xs = wet.map((p) => p.x);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  width = Math.max(width, Math.max(...xs) - Math.min(...xs) + 2.4);
  const z0 = Math.min(s[i0].z, s[i1].z) - 1.75;
  const z1 = Math.min(zMax, Math.max(s[i0].z, s[i1].z) + 1.75);
  const top = Math.round((Math.max(P.hf.height(cx, z0), P.hf.height(cx, z1)) + 0.05) * 1000) / 1000;
  P.deck(name, cx, z0, cx, z1, width, top);
  P.out.paths.push({ id: name, points: [{ x: cx, y: top, z: z0 }, { x: cx, y: top, z: z1 }], width: Math.min(width, 3.6), surface: 'boards', main: true });
}

export function fence(P: Parts, x0: number, z0: number, x1: number, z1: number, h: number): void {
  const g = P.range(x0, z0, x1, z1);
  P.solid(box3(x0, g.min - 0.13, z0, x1, g.max + h, z1), 'wood', { tag: 'village-fence' });
}

/** A torii over the road (decor + two round post colliders), as the world coder's `torii()` without its global list. */
export function torii(P: Parts, x: number, z: number, yaw: number, scale: number): void {
  P.decor('torii', x, z, { yaw, scale });
  const cx = Math.cos(yaw);
  const cz = -Math.sin(yaw);
  for (const s of [-1, 1]) {
    const px = x + cx * s * TORII.postX * scale;
    const pz = z + cz * s * TORII.postX * scale;
    const r = (TORII.postD * scale) / 2;
    const g = P.range(px - r, pz - r, px + r, pz + r);
    P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TORII.postH * scale, pz + r), 'wood', { tag: 'torii-post', shape: 'cylinder' });
  }
  P.clear(x - 4 * scale, z - 2, x + 4 * scale, z + 2, { trees: true, undergrowth: false, zones: false });
}

/** A resume shrine: the checkpoint by the road and its stone lantern a metre off. */
export function shrine(P: Parts, th: (x: number, z: number) => number, s: { name: string; x: number; z: number; toward: XZ; zones?: Box3[] }): void {
  const yaw = yawOf({ x: s.toward[0] - s.x, y: 0, z: s.toward[1] - s.z });
  // (`zones`: the shrine stands off the road — `Checkpoint.activateZones`, each over a stretch of the road, arm it. ONE COPY, the level's and the
  // record's alike: never the caller's boxes, which the valley's lift would move once more with every build in the same process; and never two
  // copies, since the stretch moves the level's and does not look into a shrine's record, so the record would name the old places)
  const zones = s.zones?.length ? structuredClone(s.zones) : undefined;
  P.out.checkpoints.push({ pos: feet(th, s.x, s.z), shrine: true, name: s.name, yaw: Math.round(yaw * 1000) / 1000, ...(zones ? { activateZones: zones } : {}) });
  // the lantern 1.2 m from the shrine on the side AWAY from the road (it stood on the road before the waystation's torii)
  let lx = s.x + Math.cos(yaw) * 1.2;
  let lz = s.z - Math.sin(yaw) * 1.2;
  const rd = P.out.checks.road;
  let best = { d: Infinity, x: 0, z: 0 };
  for (let k = 1; k < rd.length; k++) {
    const a = rd[k - 1];
    const b = rd[k];
    const L2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((s.x - a.x) * (b.x - a.x) + (s.z - a.z) * (b.z - a.z)) / L2));
    const px = a.x + (b.x - a.x) * t;
    const pz = a.z + (b.z - a.z) * t;
    const d = Math.hypot(s.x - px, s.z - pz);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  if (best.d > 0.05 && best.d < Infinity) {
    lx = s.x + ((s.x - best.x) / best.d) * 1.2;
    lz = s.z + ((s.z - best.z) / best.d) * 1.2;
  }
  P.decor('stoneLantern', lx, lz, { yaw, tag: 'resume-shrine' });
  P.out.checks.shrines.push({ name: s.name, x: s.x, z: s.z, ...(zones ? { zones } : {}) });
  // (4 m: a thicket zone's corner just outside a 3 m square still came within the shrine rule's 3 m)
  P.clear(s.x - 4, s.z - 4, s.x + 4, s.z + 4, { trees: true, undergrowth: true, zones: true });
}

/** A fight ground: 12 × 12 m cleared of trunks and scenery boulders, and recorded for the validator. */
export function fightGround(P: Parts, key: string, [x, z]: XZ, ambush = false, stealth = false): void {
  // (1 m beyond the square: a trunk centred just outside it still stood into it; the terrain's scenery boulders — seeded,
  // they move with the seed — go from the square too, a boulder centred within 2 m outside it)
  P.clear(x - 7, z - 7, x + 7, z + 7, { trees: true, undergrowth: false, zones: false });
  P.clear(x - 8, z - 8, x + 8, z + 8, { trees: false, undergrowth: false, zones: false, rocks: true });
  P.out.checks.fights.push({ key, x, z, ...(ambush ? { ambush } : {}), ...(stealth ? { stealth } : {}) });
}

export type { Door };

/** HER APPROACH ON THE FRONT GATE's AXIS (x = the centre of `LEG2.court.gateX` on her pad, x0 −37: −20): `spur-top` is a
 *  jog from the spur stair's top — a quarter turn right, a straight, a quarter turn left — ending on the axis at `axisFrom`,
 *  south of the river torii; `court-approach` runs straight up the axis to its own last point's z (her gate's line; the A2 floor's first
 *  point, which the world coder overrides to the same axis). Heights: the route's own at each z. */
export function approachCentred(spurTop: Vec3[], approach: Vec3[]): { spurTop: Vec3[]; approach: Vec3[] } | null {
  if (spurTop.length < 2 || approach.length < 2) return null;
  const ax = -37 + (LEG2.court.gateX[0] + LEG2.court.gateX[1]) / 2;
  const route = [...spurTop, ...approach.slice(1)];
  const yAt = (z: number): number => {
    for (let k = 1; k < route.length; k++) {
      const p = route[k - 1];
      const q = route[k];
      if ((z - p.z) * (z - q.z) <= 0 && q.z !== p.z) return p.y + ((q.y - p.y) * (z - p.z)) / (q.z - p.z);
    }
    return route[route.length - 1].y;
  };
  // (a JOG from the spur stair's top (−30.5, 184) onto the axis by `axisFrom`, a metre short of the river torii at z 192 so
  // the path runs straight and centred between its posts: a quarter turn right off the stair's heading (+z) onto +x, a
  // straight, a quarter turn left onto +z on the axis — both of radius R = (axisFrom − 184) / 2, the gentlest such lead-in in
  // that length (10.5 m sideways in 7 m: no S that leaves along the stair fits; R 3.5 m). It replaces the S that crossed the
  // torii's line at x −22.5, through its west post.)
  const c0 = spurTop[0];
  const end = { x: ax, z: LEG2.approach.axisFrom };
  const sgn = Math.sign(end.x - c0.x);
  const R = (end.z - c0.z) / 2;
  const L = Math.abs(end.x - c0.x) - 2 * R;
  if (L < 0) return null;
  const curve: Vec3[] = [];
  const N = 10;
  const at = (x: number, z: number) => curve.push({ x: +x.toFixed(3), y: +yAt(z).toFixed(3), z: +z.toFixed(3) });
  // the first quarter (centre (c0.x + sgn R, c0.z)): from heading +z to heading sgn·x
  for (let i = 1; i <= N; i++) {
    const th = ((Math.PI / 2) * i) / N;
    at(c0.x + sgn * R * (1 - Math.cos(th)), c0.z + R * Math.sin(th));
  }
  // the straight, then the second quarter (centre (end.x − sgn R, end.z)): from heading sgn·x to heading +z
  for (let i = 0; i <= N; i++) {
    const th = ((Math.PI / 2) * i) / N;
    at(end.x - sgn * R + sgn * R * Math.sin(th), end.z - R * Math.cos(th));
  }
  const last = approach[approach.length - 1];
  return {
    spurTop: [c0, ...curve],
    approach: [curve[curve.length - 1], { x: ax, y: +yAt((end.z + last.z) / 2).toFixed(3), z: +((end.z + last.z) / 2).toFixed(3) }, { x: ax, y: last.y, z: last.z }],
  };
}
