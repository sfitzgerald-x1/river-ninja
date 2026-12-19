// ARENA 3 (A3) — the journey coder (loan). Built from its frame (`ArenaFrame`, arenaKit.ts), every point relative to
// `frame.stop`'s pad: today's layout builds today's arena to the µm (identity.test), any other layout the same fight.

import type { Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';

import { bossSpawn, deck, DECK_H, DOOR_H, fortRecord, registerArena, softWall, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';

// ------------------------------------------------------------------------------------------------ A3
/** The Hollow Ronin's sunken shrine: a graveyard behind broken 3 m walls (S, W, E, with gaps), open north to the great
 *  stair, the ruined shrine's base, the collapsed hall's two wall stubs as a kick pair of decks, tombstones, a plinth. */
export function buildArena3(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const g = 103;
  // PAD-RELATIVE (the journey coder's conversion): every point is today's design point measured from TODAY's pad corner
  // (x 30, z 117) and laid from THIS layout's pad corner — on today's layout the same numbers, anywhere else the same
  // fight relative to the pad (the pin: arena3.test.ts)
  const X = (x: number) => P.x0 + (x - A3_PAD0.x);
  const Z = (z: number) => P.z0 + (z - A3_PAD0.z);
  const R = (x0: number, z0: number, x1: number, z1: number) => rectXZ(X(x0), Z(z0), X(x1), Z(z1));
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const w = (r: { x0: number; z0: number; x1: number; z1: number }, h = 3) => softWall(b, r, y, h, 'stone', 'temple-wall', g, line);
  // broken walls: the entrance at pad x +9 … +13 (south, the shrine stairs' mouth) in its GATEHOUSE (posts pad x +7 … +9
  // and +13 … +15: the walls stop at the posts' outer faces); gaps where they have fallen; the north is open to the great
  // stair — the WARD closes all of it while the Ronin fights (below)
  w(rectXZ(P.x0, P.z0, X(39) - GATEHOUSE_POST, P.z0 + 0.6));
  w(rectXZ(X(43) + GATEHOUSE_POST, P.z0, X(54), P.z0 + 0.6));
  w(rectXZ(X(56.5), P.z0, P.x1, P.z0 + 0.6), 2.2);
  w(rectXZ(P.x0, P.z0 + 0.6, P.x0 + 0.6, Z(128)));
  w(rectXZ(P.x0, Z(131), P.x0 + 0.6, Z(135)), 2.4);
  w(rectXZ(P.x1 - 0.6, P.z0 + 0.6, P.x1, Z(126)));
  w(rectXZ(P.x1 - 0.6, Z(129), P.x1, Z(136)));
  // the ruined shrine's stone base: a 0.6 m PLINTH (cover in the Ronin's fight). It was tagged 'ronin-shrine', which the
  // renderer draws as a hall with its roof at the solid's top — a roof lying on the ground (the user: "a weird house that
  // is just a roof on the ground"); a plinth it is (the same box: the tuned fight floor does not change)
  b.grounded(R(31.5, 121, 38.5, 133), y + 0.6, 'stone', { tag: 'plinth', group: g });
  // the collapsed hall's standing wall stubs: two decks 4.2 m (2 m thick), faces 3 m apart — a kick pair
  deck(b, R(49, 128.6, 56, 130.6), y, 'stone', 'temple-wall', g, decks);
  deck(b, R(49, 133.6, 56, 135.6), y, 'stone', 'temple-wall', g, decks);
  // broken low walls and tombstones (0.6 m cover)
  for (const r of [R(40, 133, 43, 133.6), R(40, 124, 43, 124.6)]) b.grounded(r, y + 0.6, 'stone', { tag: 'temple-wall', group: g });
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 4; i++) {
      const cx = 47 + i * 3 + row * 1.5;
      const cz = 123 + row * 4;
      b.grounded(R(cx - 0.4, cz - 0.29, cx + 0.4, cz + 0.29), y + 0.6, 'stone', { tag: 'grave', group: g });
    }
  // the central plinth (deck 3 m)
  decks.push(platform(b, X(43.8), Z(131), 1.2, 3, g).id);
  for (const [mx, mz] of [
    [38, 124],
    [54, 128],
    [44, 142],
    [58, 146],
  ])
    b.decorAt('mist', X(mx), Z(mz), { scale: 0.35, tag: 'ronin' });
  for (const [lx, lz] of [
    [37.5, 119.5],
    [44.5, 119.5],
    [42, 140],
    [50, 140],
  ])
    b.decorAt('stoneLantern', X(lx), Z(lz), { tag: 'ronin' });
  // (the south torii on the approach: build.ts `arenaApproach`)
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, Z(148.4));
  const gate = box3(X(39), y, P.z0, X(43), y + DOOR_H, P.z0 + 0.6);
  // THE ENTRANCE GATEHOUSE (the user: you cannot leave a boss fight): posts and a lintel to the floor + 12 — the shut door
  // has no top to stand on
  entranceGatehouse(b, gate, y, y + A3_GATEHOUSE_TOP, g, box3(court.x0, y, court.z0, court.x1, y + 8, court.z1));
  const boss = bossSpawn(b, 'hollowRonin', 3, X(46), Z(138), Math.PI, y);
  const seal = frame.seal;
  registerArena({
    stop: 'A3',
    fortId: 3,
    boss: 'hollowRonin',
    floorY: y,
    clearRadius: 4,
    chargeLanes: [],
    kickPairs: [{ lane: R(49, 130.6, 56, 133.6), axis: 'x' }],
    entry: [X(41), P.z0],
    exit: [X(46), Z(149)],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  const fort: FortWithLeaves = fortRecord(b, 3, "The Hollow Ronin's sunken shrine", court, y, [gate, box3(X(31), y, Z(148.4), X(61), y + 3, Z(149))], boss.id, gate, [box3(X(30), y - 1, Z(117), X(62), y + DECK_H + 1, Z(149))], seal ? [seal] : [], { x: X(46.5), z: Z(144.5) });
  // THE RONIN's WARD (his ink veil; `Fort.wards`): four slabs 0.4 m outside the fort's bounds, the floor − 3 to the floor
  // + 14, butt-jointed, over every fallen gap and the open north exit; split round the gatehouse, which closes the door's
  // span to the floor + 12. Its slabs reach under the lowest ground along them (`floorAt`).
  const house = box3(X(39) - GATEHOUSE_POST, y - 1, P.z0 - 0.4, X(43) + GATEHOUSE_POST, y + A3_GATEHOUSE_TOP, P.z0 + 0.6);
  fort.wards = wardsOf(fort.bounds, y, [house], (x, z) => b.th(x, z));
  return fort;
}

/** Today's A3 pad corner (x0, z0): the design's origin — every arena 3 point is measured from it. */
export const A3_PAD0 = { x: 30, z: 117 } as const;
/** The gatehouse's top over the floor (the lip rule's height: nothing reaches it from the floor or the terrace). */
export const A3_GATEHOUSE_TOP = 12;
/** A gatehouse post's width either side of the door. */
export const GATEHOUSE_POST = 2;

// ---------------------------------------------------------------------------------------- THE WARD AND THE GATEHOUSE
// (written for arena 3 to the world coder's signatures; it lifts them into arenaKit.ts for every boss arena)

/** THE WARD (`Fort.wards`; the user: you leave a boss fight only by winning or dying): four slabs 0.4 m thick just
 *  OUTSIDE the fort's `bounds` — west and east the full length plus the corners, north and south butt-jointed between
 *  them (no overlaps) — from the floor − 3 to the floor + 14, covering every fallen gap and the open exit. A slab is split
 *  round each `opening` (the gate, closed by its gatehouse) along the side it crosses. `floorAt(x, z)` (optional: the
 *  ground or a water bed under the slab's line, e.g. a channel running out under it) takes a slab's bottom down to 0.5 m
 *  under the lowest ground along it when that is below the floor − 3 (nothing swims under a ward). */
export function wardsOf(bounds: Box3, floorY: number, openings: Box3[] = [], floorAt?: (x: number, z: number) => number): Box3[] {
  const T = 0.4;
  const y0 = Math.round((floorY - 3) * 1000) / 1000;
  const y1 = Math.round((floorY + 14) * 1000) / 1000;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const { min: lo, max: hi } = bounds;
  const sides: { box: Box3; axis: 'x' | 'z' }[] = [
    { box: box3(lo.x - T, y0, lo.z - T, lo.x, y1, hi.z + T), axis: 'z' }, // west (+ corners)
    { box: box3(hi.x, y0, lo.z - T, hi.x + T, y1, hi.z + T), axis: 'z' }, // east (+ corners)
    { box: box3(lo.x, y0, lo.z - T, hi.x, y1, lo.z), axis: 'x' }, // south (between)
    { box: box3(lo.x, y0, hi.z, hi.x, y1, hi.z + T), axis: 'x' }, // north (between)
  ];
  const out: Box3[] = [];
  for (const side of sides) {
    const { axis } = side;
    let box = side.box;
    if (floorAt) {
      // the lowest ground along the slab's centre line, every 0.5 m
      const [a0, a1] = axis === 'x' ? [box.min.x, box.max.x] : [box.min.z, box.max.z];
      const mid = axis === 'x' ? (box.min.z + box.max.z) / 2 : (box.min.x + box.max.x) / 2;
      let low = Infinity;
      for (let t = a0; t <= a1 + 1e-6; t += 0.5) low = Math.min(low, axis === 'x' ? floorAt(t, mid) : floorAt(mid, t));
      if (low - 0.5 < box.min.y) box = box3(box.min.x, r3(low - 0.5), box.min.z, box.max.x, box.max.y, box.max.z);
    }
    // the openings crossing this slab (within 1.5 m of its plane), as spans along its long axis
    const near = (o: Box3) =>
      axis === 'x' ? o.max.z >= box.min.z - 1.5 && o.min.z <= box.max.z + 1.5 && o.max.x > box.min.x && o.min.x < box.max.x : o.max.x >= box.min.x - 1.5 && o.min.x <= box.max.x + 1.5 && o.max.z > box.min.z && o.min.z < box.max.z;
    const spans = openings.filter(near).map((o) => (axis === 'x' ? [o.min.x, o.max.x] : [o.min.z, o.max.z]) as [number, number]).sort((a, b) => a[0] - b[0]);
    let at = axis === 'x' ? box.min.x : box.min.z;
    const end = axis === 'x' ? box.max.x : box.max.z;
    const piece = (a: number, b: number) => {
      if (b - a < 1e-6) return;
      out.push(axis === 'x' ? box3(r3(a), box.min.y, box.min.z, r3(b), box.max.y, box.max.z) : box3(box.min.x, box.min.y, r3(a), box.max.x, box.max.y, r3(b)));
    };
    for (const [a, b] of spans) {
      piece(at, Math.max(at, a));
      at = Math.max(at, b);
    }
    piece(at, end);
  }
  return out;
}

/** THE ENTRANCE GATEHOUSE: a post either side of the gate (2 m wide) and a capped LINTEL over it from the door's top to
 *  `top` (the lip rule's height), through the wall and 0.4 m beyond the door's outer face (the ward's plane) — the shut
 *  door has no top to stand on, and the ward's split round the gate meets the posts. `court` (optional: the arena's
 *  courtyard) names the inside: there the posts stop FLUSH with the door's inner face, where the gate's leaves hang and
 *  swing in (`gateLeavesOf`); without it they also run 0.4 m beyond the inner face. Returns [post, post, lintel]. */
export function entranceGatehouse(b: LevelBuilder, gate: Box3, floorY: number, top: number, group: number, court?: Box3): Solid[] {
  const thinX = gate.max.x - gate.min.x < gate.max.z - gate.min.z;
  const POST = GATEHOUSE_POST;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  // through the wall: 0.4 m beyond the door's outer face (the ward's plane); on the inside flush with its inner face when
  // the court is known (the leaves' hinge line), else 0.4 m beyond it too
  const lo = thinX ? gate.min.x : gate.min.z;
  const hi = thinX ? gate.max.x : gate.max.z;
  const mid = (lo + hi) / 2;
  const inward = court ? Math.sign((thinX ? (court.min.x + court.max.x) / 2 : (court.min.z + court.max.z) / 2) - mid) || 1 : 0;
  const d0 = inward < 0 ? lo : lo - 0.4;
  const d1 = inward > 0 ? hi : hi + 0.4;
  const [a0, a1] = thinX ? [gate.min.z, gate.max.z] : [gate.min.x, gate.max.x];
  const rect = (s0: number, s1: number) => (thinX ? rectXZ(d0, s0, d1, s1) : rectXZ(s0, d0, s1, d1));
  const postA = b.grounded(rect(a0 - POST, a0), r3(top), 'stone', { tag: 'gatehouse', group });
  const postB = b.grounded(rect(a1, a1 + POST), r3(top), 'stone', { tag: 'gatehouse', group });
  const lb = thinX ? box3(d0, gate.max.y, a0, d1, r3(top), a1) : box3(a0, gate.max.y, d0, a1, r3(top), d1);
  const lintel = b.solid(lb, 'stone', { tag: 'gatehouse-lintel', group });
  void floorY;
  return [postA, postB, lintel];
}
