// ARENA 3 (A3) — the journey coder (loan). Built from its frame (`ArenaFrame`, arenaKit.ts), every point relative to
// `frame.stop`'s pad: today's layout builds today's arena to the µm (identity.test), any other layout the same fight.

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';
import { ASCENT } from './layout';

import { type ArenaFrame, type ArenaInfo, bossSpawn, deck, DECK_H, DOOR_H, entranceGatehouse, fortRecord, type FortWithLeaves, GATEHOUSE_POST, LATE_SOLIDS, registerArena, softWall, wardsOf } from './arenaKit';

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
  const low: { r: { x0: number; z0: number; x1: number; z1: number }; h: number }[] = []; // (the low walls, for his ward's strips on the journey)
  const w = (r: { x0: number; z0: number; x1: number; z1: number }, h = 3) => (low.push({ r, h }), softWall(b, r, y, h, 'stone', 'temple-wall', g, line));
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
  // ELEVATION (layout 2: the user, "more elevation pieces to make it fun to combat around"; the enemies coder's design,
  // measured in his real shrine — its exact diff): three TERRACES with stairs the player runs up (every rise ≤ 0.4 m) and
  // two 2.4 m rocks (the fallen torii beam DROPPED: the lead, dressing only, its strip the one pocket he stuck in), every top a boss-usable deck; nothing new above 0.4 m within
  // 9 m of his spawn; no 0.5–1.4 m slot to anything. ON THE JOURNEY ONLY (they are not on today's layout), and LATE: each
  // is appended after every other solid of the level (rank 2: after the braziers and the Empress's gatehouse), so no
  // solid on main changes its id on either layout; its deck id is recorded when it is appended.
  if (frame.layout !== ASCENT) {
    const lift = (r: ReturnType<typeof R>, h: number, tag: string) =>
      LATE_SOLIDS.push({ box: box3(r.x0, Math.min(b.terrainRange(r).min, y + h) - 0.6, r.z0, r.x1, y + h, r.z1), material: 'stone', tag, group: g, rank: 2, onId: (id) => decks.push(id) });
    // the NW terrace (1.2 m; 9.06 m from his spawn), its two-step stair on the north face
    lift(R(33, 138.5, 37, 145.5), 1.2, 'ronin-terrace');
    lift(R(33.5, 145.5, 36.5, 146.1), 0.8, 'ronin-stair');
    lift(R(33.5, 146.1, 36.5, 146.7), 0.4, 'ronin-stair');
    // the NE terrace (1.6 m; 9.21 m from his spawn, 2.2 m from the phantom post at 53, 144.5), its three-step stair north
    lift(R(55.2, 138.5, 59, 144.5), 1.6, 'ronin-terrace');
    lift(R(55.7, 144.5, 58.5, 145.1), 1.2, 'ronin-stair');
    lift(R(55.7, 145.1, 58.5, 145.7), 0.8, 'ronin-stair');
    lift(R(55.7, 145.7, 58.5, 146.3), 0.4, 'ronin-stair');
    // the south terrace (0.8 m), its step on the east end (1.51 m clear of the first grave row, 2 m of the south wall)
    lift(R(47, 119.6, 54, 121.2), 0.8, 'ronin-terrace');
    lift(R(54, 119.6, 54.6, 121.2), 0.4, 'ronin-stair');
    // the rock on the shrine's plinth (2.4 m over the floor), the SE rock (2.4 m; 2.8 m from the east wall, 2.2 m from the
    // south wall, 1.51 m from the graves)
    lift(R(34.3, 125.8, 35.7, 127.2), 2.4, 'ronin-rock');
    lift(R(57, 119.8, 58.6, 121.2), 2.4, 'ronin-rock');
  }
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
  // ON THE JOURNEY his EAST barrier rises to 70 (floor + 18): the east shelf beyond it stands level with a 66 top, and
  // the real player clears 66 from it (the movement coder: 18 / 30 per seed land in his court, feet up to 69.1 over the
  // slab). Reached only from leg 4 (backtracking, wards down) by the lead's ruling, but a 70 top removes the question.
  // A ward is a fight-time slab, not a solid of the level: no id moves.
  if (frame.layout !== ASCENT) {
    const xe = fort.bounds.max.x;
    fort.wards = fort.wards.map((w) => (w.min.x >= xe - 1e-6 ? box3(w.min.x, w.min.y, w.min.z, w.max.x, Math.max(w.max.y, y + 18), w.max.z) : w));
    // NO NOOK AND NO WALL TOP DURING HIS FIGHT (the lead): his ring's wards stood on the low walls' OUTER faces, so the
    // walls' 0.6 m tops were standable inside the ring (the movement coder: all seven) and every gap between wall pieces
    // was a 0.6 m nook outside his courtyard, hidden by a wall's end, where a player who only runs and throws sat and he
    // idled at his court's corner (the enemies coder's launch row). On each walled side ONE ward strip from the ring's
    // outer face to the walls' INNER face line, the whole side long, from the slabs' bottom to the ward's top: each side
    // is one sheer face in his fight — the wall tops and the gaps inside it — the south in two pieces either side of his
    // gatehouse (its posts and door close the rest). They rise with the others (the GateController seals only while the
    // player stands in his courtyard, which no strip touches, and never while any body is in a ward box: a player in a
    // gap at engagement holds the seal until he steps out). His courtyard box (the leash, the portals) is untouched.
    const B = fort.bounds;
    const T = 0.4;
    const D = 0.6; // (the low walls' thickness: their inner face line)
    const y0 = Math.min(...fort.wards.map((q) => q.min.y));
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    // a strip (x0…x1, z0…z1) along `axis`, up to `topY`: over a low wall from exactly its top (no gap, nothing standing
    // in the slab), in a gap from the slabs' bottom; `skip`: a stretch left out (the gatehouse)
    const strip = (x0: number, z0: number, x1: number, z1: number, axis: 'x' | 'z', topY: number, skip?: [number, number]) => {
      const ws = low
        .filter(({ r }) => r.x0 < x1 && r.x1 > x0 && r.z0 < z1 && r.z1 > z0)
        .map(({ r, h }) => ({ a: axis === 'x' ? r.x0 : r.z0, b: axis === 'x' ? r.x1 : r.z1, top: r3(y + h) }));
      const lo = axis === 'x' ? x0 : z0;
      const hi = axis === 'x' ? x1 : z1;
      const cuts = [...new Set([lo, hi, ...ws.flatMap((q) => [q.a, q.b]), ...(skip ?? [])].filter((v) => v >= lo && v <= hi))].sort((u, v) => u - v);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const u = cuts[k], v = cuts[k + 1], mid = (u + v) / 2;
        if (v - u < 1e-6 || (skip && mid > skip[0] && mid < skip[1])) continue;
        const cover = ws.filter((q) => q.a <= mid && q.b >= mid);
        const bottom = cover.length ? Math.max(...cover.map((q) => q.top)) : y0;
        fort.wards!.push(axis === 'x' ? box3(u, bottom, z0, v, topY, z1) : box3(x0, bottom, u, x1, topY, v));
      }
    };
    strip(B.min.x - T, B.min.z - T, B.min.x + D, B.max.z + T, 'z', y + 14); // west
    strip(B.max.x - D, B.min.z - T, B.max.x + T, B.max.z + T, 'z', y + 18); // east (to 70, as its slab)
    strip(B.min.x - T, B.min.z - T, B.max.x + T, B.min.z + D, 'x', y + 14, [X(39) - GATEHOUSE_POST, X(43) + GATEHOUSE_POST]); // south, the gatehouse left out
    // WHERE HE COUNTS AS INSIDE FOR THE SEAL (`Fort.sealInside`, the lead's ruling (a'); the captain's #368): the walls'
    // inner-face box — the strips' inner faces west, east and south, the north slab's inner face — so a player in the
    // 1.4 m band inside a wall (outside his courtyard, which stays his arena: his walking, portals, engage-on-sight) counts
    // as inside and the gate and wards seal. It touches the strips face to face, overlapping none.
    fort.sealInside = box3(B.min.x + D, fort.courtyard.min.y, B.min.z + D, B.max.x - D, fort.courtyard.max.y, B.max.z);
  }
  return fort;
}

/** Today's A3 pad corner (x0, z0): the design's origin — every arena 3 point is measured from it. */
export const A3_PAD0 = { x: 30, z: 117 } as const;
/** The gatehouse's top over the floor (the lip rule's height: nothing reaches it from the floor or the terrace). */
export const A3_GATEHOUSE_TOP = 12;

// ---------------------------------------------------------------------------------------- THE WARD AND THE GATEHOUSE
// (written for arena 3 to the world coder's signatures; it lifts them into arenaKit.ts for every boss arena)


