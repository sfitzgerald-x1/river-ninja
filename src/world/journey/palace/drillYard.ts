// I-1 (i): THE DRILL YARD (K-D) on the stretch's new strip, its walls and walks, every gate OPEN (fortress v2; stretched
// coordinates). Built pieces changed in place (ids kept): the north line (the shell's `yard-wall` runs) to 80 with its two 1 m
// slots over W0's sides closed and W1's door cut; the sanmon's four posts boxed into a closed gatehouse to 80 under a new
// lintel. New: the west wall (x −40), the x 62 wall with the postern, the lane's south wall (83; 86.2 east of x 29, within
// reach of the gorge's spine), G-D's gatehouse (its passage open), W1 (both sides of the sanmon) and W2 with their ramps,
// stairs and broken parapets, the stair in K0 up to W1's door, the stable front (its covered passage), the well, the
// drill posts, the racks and five low walls. Nothing here stands over 71.8 inside the yard: every barrier is 8.2 m over it.
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { AUTUMN_WIDER, AUTUMN_WIDER_ON } from './autumnWider';
import { INNER_MAZE_ON } from './innerMaze';
import { LADDER, PalaceBuilder } from './kit';
import { TUNNEL_OUTER, YARD_TUNNEL, YARD_TUNNEL_ON } from './yardTunnel';

export const DRILL_YARD = {
  /** the yard's floor (the terrain coder levels it to 68: until then the ground as it is, 67.0 … 68.4) */
  floor: { x0: -39.5, z0: 792, x1: 61.5, z1: 818.5 },
  northLine: { z0: 787.8, z1: 788.6 },
  /** the sanmon's gatehouse: its opening x 24.98 … 31.02 (6 m), lintel from the posts' old top */
  sanmon: { x0: 24.13, x1: 31.88, z0: 787.8, z1: 790.6, lintel: 72.9 },
  /** `landing`: the landing before it and its sill, 1.6 m under W1's deck (the Mechanics Lead, 2026-12-23): a wall that closes the yard stands 10.7 m over
   *  every footing of his before it, 7.2 m for his best flight, two bounces off a launched enemy in it, and 3.5 to spare; its top is 79.7, so none
   *  may be over 69.0. The rest is climbed BEHIND the bar, up `treads` steps, each `tread` deep, that go round the door on three sides, a bowl in W1's deck: a flight
   *  with straight sides stopped whoever walked along the wall at its side. The deck past the bowl: 1.9 m, 1.5 before its merlon */
  w1Door: { x0: 15, x1: 17, head: 73.5, stairFoot: 22, landing: 68.9, treads: 5, tread: 0.3 },
  westWall: { x0: -40.5, x1: -39.5 },
  eastWall: { x0: 61.5, x1: 62.5, z1: 833, spineFrom: 812, postern: { z0: 805.5, z1: 808.5, head: 71.5 } },
  lane: { z0: 822, z1: 823.5, x0: -62, spineFrom: 29 },
  /** (its tower reaches the west wall: a 2.5 m slot between them would be a chimney to the barrier's top) */
  gd: { x0: -39.5, x1: -31, z0: 818.5, z1: 823.5, passage: [-36, -32] as [number, number], head: 72.5, w2Door: [819, 821] as [number, number], doorHead: 73.5 },
  w1: { z0: 788.6, z1: 792, west: [-37, 24.13] as [number, number], east: [31.88, 61.5] as [number, number], ramp: [-37, -34.5] as [number, number], stairs: [6, 50] },
  w2: { z0: 818.5, z1: 822, x0: -31, x1: 56, ramp: -28, stair: 52 },
  stable: { x0: -39.5, x1: -34, z0: 797, z1: 815, roof: 71.8, posts: [797, 801.4, 805.8, 810.2, 814.6] },
  well: { x: -23, z: 804, half: 0.9, h: 0.9 },
  /** the archers' range, in the east: 18 m and more from the entrance's shrine */
  posts: { xs: [47.6, 49.73, 51.87, 54, 56.13, 58.27, 60.4], z: 812, half: 0.15, h: 1.8 },
  racks: { xs: [36, 41, 46], z: 815, len: 2, depth: 0.5, h: 1.5 },
  lowWalls: [[-14, 811], [-4, 797], [18, 813], [24, 806], [42, 803]] as [number, number][],
};

/** the rim's ground stands over the wall's top here (a run ends there: nothing buried in the rock) */
const ends = (b: PalaceBuilder, x: number, z0: number, z1: number, top: number) => b.low(x, z0, x + 1, z1) >= top - 0.5;

/** W1's DECK BESIDE THE BOWL behind its door: its half along the wall, west and east of it, and the sides of the bowl's treads. (The half towards the yard
 *  is one piece, `buildDrillYard`: the mortar is drawn piece by piece, and cut at the bowl its courses did not meet on the face the yard sees.) Laid after
 *  the palace's gates and garrison, which stand on none of it. */
export function closeW1Bowl(level: Level): void {
  if (INNER_MAZE_ON.on) return;
  const D = DRILL_YARD, w1 = D.w1, { x0, x1, treads, tread } = D.w1Door, b = new PalaceBuilder(level), deck = LADDER.deck, out = treads * tread;
  b.block(w1.west[0], w1.z0, x0 - out, bowlEnd(), deck, 'stone', 'walk-deck');
  b.block(x1 + out, w1.z0, w1.west[1], bowlEnd(), deck, 'stone', 'walk-deck');
  for (let k = 2; k <= treads; k++) {
    const near = (k - 1) * tread, far = k * tread;
    b.block(x0 - far, w1.z0, x0 - near, w1.z0 + near, treadTop(k), 'stone', 'walk-stair');
    b.block(x1 + near, w1.z0, x1 + far, w1.z0 + near, treadTop(k), 'stone', 'walk-stair');
  }
}

/** the bowl behind W1's door: from the wall's inner face to the edge of its highest tread */
const bowlEnd = () => DRILL_YARD.w1.z0 + DRILL_YARD.w1Door.treads * DRILL_YARD.w1Door.tread;
/** the top of its `k`-th tread from the door: equal risers from the sill to the deck */
const treadTop = (k: number) => DRILL_YARD.w1Door.landing + ((LADDER.deck - DRILL_YARD.w1Door.landing) * k) / (DRILL_YARD.w1Door.treads + 1);
/** THE STONE BEFORE THE YARD's NORTH WALL with the wider autumn behind it (`autumnWider.ts`), as high as that wall, and nobody stands on it: its last 0.3 m sheds him, in strips no wider than the slide-off fence.
 *  THE OLD GATEHOUSE G-D is one such mass. AUTUMN's GATE TOWER is the other: closed toward the yard, and in it the room, open only to the north, where `gateOpenings` (gardenDoors.ts) cuts the wall */
function northMasses(b: PalaceBuilder): void {
  const { gate: Q, northTop: top } = AUTUMN_WIDER, { gd: G, lane } = DRILL_YARD, cut = top - 0.3, strips = 3, wide = (lane.z0 - G.z0) / strips, r3 = (v: number) => Math.round(v * 1000) / 1000;
  const shed = (x0: number, x1: number) => {
    for (let i = 0; i < strips; i++) b.slab(x0, cut, r3(G.z0 + i * wide), x1, top, r3(G.z0 + (i + 1) * wide), 'stone', 'court-coping').slideTop = true;
  };
  b.block(G.x0, G.z0, G.x1, lane.z0, cut, 'stone', 'court-wall');
  shed(G.x0, G.x1);
  // (the room's two sides and its back, and over its ceiling one piece)
  b.block(Q.x0, Q.z0, Q.open[0], lane.z0, Q.head, 'stone', 'court-wall');
  b.block(Q.open[1], Q.z0, Q.x1, lane.z0, Q.head, 'stone', 'court-wall');
  b.block(Q.open[0], Q.z0, Q.open[1], Q.back, Q.head, 'stone', 'court-wall');
  b.slab(Q.x0, Q.head, Q.z0, Q.x1, cut, lane.z0, 'stone', 'court-wall');
  shed(Q.x0, Q.x1);
}

/** `lowLanding` false: the landing before W1's door at the deck's own height (a comparison build). `tunnel`: gate 2 opens into the tunnel to the garden */
export function buildDrillYard(level: Level, lowLanding = true, tunnel = YARD_TUNNEL_ON.on): Solid[] {
  const D = DRILL_YARD;
  const b = new PalaceBuilder(level);
  const W = LADDER.barrier, S = LADDER.barrierSpine, deck = LADDER.deck;
  /** autumn lies right behind the yard's north wall (only with the tunnel, which closes it in the east) */
  const wider = tunnel && AUTUMN_WIDER_ON.on;

  // THE NORTH LINE (the shell's `yard-wall` runs at z 787.8 … 788.6) to 80; the two 1 m slots over W0's sides closed
  const north = level.solids.filter((s) => s.tag === 'yard-wall' && Math.abs(s.box.min.z - D.northLine.z0) < 0.05 && Math.abs(s.box.max.z - D.northLine.z1) < 0.05);
  for (const s of north) {
    const x0 = Math.abs(s.box.min.x - 14.5) < 0.05 ? 13.5 : Math.abs(s.box.min.x - 38.5) < 0.05 ? 37.5 : s.box.min.x;
    b.reshape(s, box3(x0, s.box.min.y, s.box.min.z, s.box.max.x, W, s.box.max.z));
  }
  // W1's DOOR (from K0, x 15 … 17): skipped when the indoor maze replaces K0 (north wall stays flush plain stone)
  const over = north.find((s) => s.box.min.x <= D.w1Door.x0 + 1e-6 && s.box.max.x >= D.w1Door.x1 - 1e-6);
  if (over && !INNER_MAZE_ON.on) {
    const ob = over.box;
    b.reshape(over, box3(D.w1Door.x1, ob.min.y, ob.min.z, ob.max.x, W, ob.max.z));
    b.block(ob.min.x, ob.min.z, D.w1Door.x0, ob.max.z, W, 'stone', 'court-wall');
    b.slab(D.w1Door.x0, D.w1Door.head, ob.min.z, D.w1Door.x1, W, ob.max.z, 'stone', 'lintel');
    // the stair in K0 up to the door (2 m wide, along the wall's south face), its landing with the sill, and the fronts of the bowl's treads up to the deck
    const land = lowLanding ? D.w1Door.landing : deck;
    b.stair('-x', D.w1Door.x1, D.w1Door.stairFoot, ob.min.z - 2, ob.min.z, land, 'walk-stair');
    b.block(14.5, ob.min.z - 2, D.w1Door.x1, ob.max.z, land, 'stone', 'walk-deck');
    if (lowLanding)
      for (let k = 1; k <= D.w1Door.treads; k++) {
        const far = k * D.w1Door.tread;
        b.block(D.w1Door.x0 - far, D.w1.z0 + far - D.w1Door.tread, D.w1Door.x1 + far, D.w1.z0 + far, treadTop(k), 'stone', 'walk-stair');
      }
  }
  // THE SANMON: its four posts boxed into a closed gatehouse (two sides of two halves each) under a new lintel, to 80
  const posts = level.solids.filter((s) => s.tag === 'temple-gate-post' && s.box.min.z >= D.sanmon.z0 - 0.05 && s.box.max.z <= D.sanmon.z1 + 0.05).sort((a, c) => a.box.min.x - c.box.min.x || a.box.min.z - c.box.min.z);
  const mid = (D.sanmon.z0 + D.sanmon.z1) / 2;
  for (const s of posts) {
    const west = s.box.min.x < 28;
    const front = s.box.min.z < 789;
    // (a ROUND solid is the circle inside its box: a square box, so that box and body are one; each at the middle of its half)
    const z = front ? (D.sanmon.z0 + mid) / 2 : (mid + D.sanmon.z1) / 2, r = (24.98 - D.sanmon.x0) / 2;
    b.reshape(s, box3(west ? D.sanmon.x0 : 31.02, s.box.min.y, z - r, west ? 24.98 : D.sanmon.x1, W, z + r));
  }
  // (from wall end to wall end, over the round posts: between the wall and a lintel no wider than the opening a niche 0.75 m wide stood open in
  // front of each post, from the lintel's foot to 80, right over the first gate; their old boxes hid it)
  b.slab(D.sanmon.x0 + 0.1, D.sanmon.lintel, D.sanmon.z0, D.sanmon.x1 - 0.1, W, D.sanmon.z1, 'stone', 'lintel');
  // (the posts are ROUND, as drawn: the yard wall's ends met them along a line only, so each runs 0.1 m into its post; gate 1's bar laps them
  // too, `gates.ts`; the world coder's joint check, 2026-12-22)
  for (const s of level.solids) {
    if (s.tag !== 'yard-wall' && s.tag !== 'court-wall') continue;
    const B = s.box;
    if (Math.abs(B.min.z - D.northLine.z0) > 0.05 || Math.abs(B.max.z - D.northLine.z1) > 0.05) continue;
    if (Math.abs(B.max.x - D.sanmon.x0) < 0.02) b.reshape(s, box3(B.min.x, B.min.y, B.min.z, D.sanmon.x0 + 0.1, B.max.y, B.max.z));
    else if (Math.abs(B.min.x - D.sanmon.x1) < 0.02) b.reshape(s, box3(D.sanmon.x1 - 0.1, B.min.y, B.min.z, B.max.x, B.max.y, B.max.z));
  }

  // THE WEST WALL (x −40) and THE x 62 WALL with the postern (80; 86.2 from z 812, within reach of the gorge's spine). The west wall is
  // as high as the lane's: the stable's roof stands right beside it, and behind its north corner lies the lane (`barrierLane`)
  b.block(D.westWall.x0, D.w1.z0, D.westWall.x1, D.lane.z0, LADDER.barrierLane, 'stone', 'court-wall');
  const E = D.eastWall;
  // Postern removed on the user's word: flush plain stone wall from W1 to spineFrom (no doorway, lintel, or recess).
  b.block(E.x0, D.w1.z0, E.x1, E.spineFrom, W, 'stone', 'court-wall');
  b.block(E.x0, E.spineFrom, E.x1, E.z1, S, 'stone', 'court-wall');

  // THE LANE's SOUTH WALL (z 822 … 823.5): west of G-D to the rim, G-D to x 29 at 83, x 29 to the x 62 wall at 86.2
  let wx = D.gd.x0;
  // (its west run as high as the west wall it meets: 1 m lower, whoever came down on it at x -40 had no way off)
  const L = LADDER.barrierLane, lane = L;
  if (!wider) {
    while (wx > D.lane.x0 && !ends(b, wx - 1, D.lane.z0, D.lane.z1, lane)) wx -= 1;
    b.block(wx, D.lane.z0, D.gd.x0, D.lane.z1, lane, 'stone', 'court-wall');
  }
  const G = D.gd;
  if (tunnel) {
    // THE TUNNEL TO THE GARDEN (`yardTunnel.ts`): the old gatehouse is plain wall, and the lane's wall opens at gate 2, under its lintel. (The tunnel's own
    // side walls stand between the opening and the wall's ends)
    if (wider) {
      // (one wall from the garden's west wall to the tunnel: autumn's gate is cut into it)
      b.block(AUTUMN_WIDER.west.x0, D.lane.z0, TUNNEL_OUTER.x0, D.lane.z1, AUTUMN_WIDER.northTop, 'stone', 'court-wall');
      northMasses(b);
    } else {
      b.block(G.x0, G.z0, G.x1, G.z1, L, 'stone', 'court-wall');
      b.block(G.x1, D.lane.z0, TUNNEL_OUTER.x0, D.lane.z1, L, 'stone', 'court-wall');
    }
    b.block(TUNNEL_OUTER.x1, D.lane.z0, E.x0, D.lane.z1, S, 'stone', 'court-wall');
    b.slab(YARD_TUNNEL.x0, YARD_TUNNEL.head, YARD_TUNNEL.gateZ0, YARD_TUNNEL.x1, S, YARD_TUNNEL.gateZ1, 'stone', 'lintel');
  } else {
    b.block(D.gd.x1, D.lane.z0, D.lane.spineFrom, D.lane.z1, L, 'stone', 'court-wall');
    b.block(D.lane.spineFrom, D.lane.z0, E.x0, D.lane.z1, S, 'stone', 'court-wall');
    // G-D's GATEHOUSE: a closed tower to 84 over its passage, 83 at its thin east jamb (open; its portcullis is I-2's)
    // (its thick west jamb and the lintel over the passage: too wide for a coping)
    b.block(G.x0, G.z0, G.passage[0], G.z1, LADDER.thickGd, 'stone', 'gatehouse');
    // (its east jamb carries W2's DOOR: a 2 m opening at the deck's height, z 819 … 821, onto the passage — open; barred in I-2)
    const dz = G.w2Door;
    b.block(G.passage[1], G.z0, G.x1, dz[0], L, 'stone', 'gatehouse');
    b.block(G.passage[1], dz[1], G.x1, G.z1, L, 'stone', 'gatehouse');
    b.block(G.passage[1], dz[0], G.x1, dz[1], deck, 'stone', 'door-sill'); // (the door's sill: W2's deck carried through)
    b.slab(G.passage[1], G.doorHead, dz[0], G.x1, L, dz[1], 'stone', 'lintel');
    b.slab(G.passage[0], G.head, G.z0, G.passage[1], LADDER.thickGd, G.z1, 'stone', 'lintel');
  }

  // W1, THE GATE GALLERY (70.5): west of the sanmon (its rubble ramp at x −37, its stair at x 6) and east of it (stair x 50)
  const w1 = D.w1;
  // (with the bowl behind its door the west run is only as deep as the way past it: `closeW1Bowl` lays the half along the wall)
  for (const [x0, x1] of [w1.west, w1.east]) b.block(x0, lowLanding && !INNER_MAZE_ON.on && x0 === w1.west[0] ? bowlEnd() : w1.z0, x1, w1.z1, deck, 'stone', 'walk-deck');
  b.stair('-z', w1.z1, w1.z1 + 4.8, w1.ramp[0], w1.ramp[1], deck, 'rubble');
  // (the lead's ruling on the enemies coder's arrival check: the floor pocket between the yard's west wall, W1, the ramp's west
  // side and the stable front — x −40 … −37, z 792 … 797, walled on four sides — is filled to the deck: W1's deck carried south;
  // and from the north line, not from W1's south face: W1 stops at x −37, and the slot west of its end was a hole 2.5 m deep that
  // he could drop into, where no white assassin reached him and whose floor, cut off from theirs, let the gate open by itself)
  b.block(-40, w1.z0, w1.ramp[0], D.stable.z0, deck, 'stone', 'rubble');
  const heads: [number, number][] = [w1.ramp];
  for (const sx of w1.stairs) {
    b.stair('-z', w1.z1, w1.z1 + 3.6, sx - 1.25, sx + 1.25, deck, 'walk-stair');
    heads.push([sx - 1.25, sx + 1.25]);
  }
  // (no perch: from the stones' tops, 3.7 m over the yard, nothing below could reach him)
  // Outer rampart merlons stay shut: guard south yard wall & Gate 1 (91.7 m) — Movement Audit flew 1.67 m alone / 0.95 m beside a launched red (< 3.6 m bar).
  for (const [x0, x1] of [w1.west, w1.east]) for (const s of b.merlons(true, x0, x1, w1.z1 - 0.4, w1.z1, deck, heads)) s.slideTop = true;
  // W2, THE YARD's NORTH RAMPART (70.5) from G-D's east face: its rubble ramp at x −28 and its stair at x 52
  const w2 = D.w2;
  // (the tunnel's mouth and autumn's gate tower cut it, deck and merlons alike)
  const mouth: [number, number][] = [...(wider ? [[AUTUMN_WIDER.gate.x0, AUTUMN_WIDER.gate.x1] as [number, number]] : []), ...(tunnel ? [[TUNNEL_OUTER.x0, TUNNEL_OUTER.x1] as [number, number]] : [])];
  let from = w2.x0;
  for (const [x0, x1] of [...mouth, [w2.x1, w2.x1]]) {
    b.block(from, w2.z0, x0, w2.z1, deck, 'stone', 'walk-deck');
    from = x1;
  }
  b.stair('+z', w2.z0 - 5.3, w2.z0, w2.ramp - 1.25, w2.ramp + 1.25, deck, 'rubble');
  b.stair('+z', w2.z0 - 4.2, w2.z0, w2.stair - 1.25, w2.stair + 1.25, deck, 'walk-stair');
  // (0.8 m, not 1.2: the drill yard's archers stand up there, and over 1.2 m two of the eight had a line to the middle of the yard)
  b.merlons(true, w2.x0, w2.x1, w2.z0, w2.z0 + 0.4, deck, [[w2.ramp - 1.25, w2.ramp + 1.25], [w2.stair - 1.25, w2.stair + 1.25], ...mouth], 2.5, 1.5, 0.8);

  // THE STABLE FRONT: pitched roof in 4 stepped courses (1.375 m each <= SLIDE_TOP_MAX_WIDTH, falling +x toward the yard with slideTop) over the covered passage; footprint and 5 posts stay.
  const St = D.stable;
  for (const z of St.posts) b.block(St.x1 - 0.4, z, St.x1, z + 0.4, St.roof - 0.3, 'wood', 'stable-post');
  const courses = 4, stepW = (St.x1 - St.x0) / courses, stepH = 0.35;
  for (let i = 0; i < courses; i++) {
    const x0 = St.x0 + i * stepW, x1 = i + 1 === courses ? St.x1 : x0 + stepW;
    const top = Math.round((St.roof + (courses - 1 - i) * stepH) * 100) / 100;
    b.slab(x0, St.roof - 0.3, St.z0, x1, top, St.z1, 'roof', 'stable-roof').slideTop = true;
  }
  // THE DRESSING: the well (0.9), the drill posts, the racks, five low walls (≤ 1.2) as cover
  const Wl = D.well;
  b.block(Wl.x - Wl.half, Wl.z - Wl.half, Wl.x + Wl.half, Wl.z + Wl.half, b.low(Wl.x - Wl.half, Wl.z - Wl.half, Wl.x + Wl.half, Wl.z + Wl.half) + Wl.h, 'stone', 'well');
  for (const x of D.posts.xs) { const h = D.posts.half; b.block(x - h, D.posts.z - h, x + h, D.posts.z + h, b.low(x - h, D.posts.z - h, x + h, D.posts.z + h) + D.posts.h, 'wood', 'drill-post'); }
  for (const x of D.racks.xs) { const R = D.racks; b.block(x, R.z - R.depth / 2, x + R.len, R.z + R.depth / 2, b.low(x, R.z - R.depth / 2, x + R.len, R.z + R.depth / 2) + R.h, 'wood', 'weapon-rack'); }
  for (const [x, z] of D.lowWalls) b.block(x - 2, z - 0.3, x + 2, z + 0.3, b.low(x - 2, z - 0.3, x + 2, z + 0.3) + 1.1, 'stone', 'low-wall');
  return b.added;
}
