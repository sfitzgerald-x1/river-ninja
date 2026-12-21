// ARENA 2 (A2) — the Dragon Empress's lantern court (the combat coder, on loan for the journey). Built from its frame
// (`ArenaFrame`, arenaKit.ts): every point is RELATIVE TO HER PAD (`frame.stop.pad`, floor `frame.stop.y`) — today's
// layout gives today's level exactly (identity.test.ts); a layout that moves her court moves all of it with the pad.
// What stands round it is not hers: the south torii (build.ts `arenaApproach`), the channel (relief: `channelOf(stop)`),
// her guards' posts (build.ts, offset by the frame), the seal (`frame.seal`, absolute).

import { box3, type Box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';
import { channelOf } from './relief';
import { ASCENT } from './layout';
import { bossSpawn, deck, DECK_H, DOOR_H, entranceGatehouse, fortRecord, GATEHOUSE_POST, LATE_SOLIDS, registerArena, softWall, wardsOf, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';

/** Her court's points as offsets from the pad's (x0, z0) corner (today: the pad is x −37 … −3, z 0 … 30). */
export const A2 = {
  /** The south entrance gap (and its gate), x offsets. */
  gate: { u0: 5, u1: 9 },
  /** ON THE JOURNEY the gate is CENTRED on the palace's façade (the user: "dragon empress castle entrance should be
   *  centered … Line the gate on the other side of the river with the centered entrance"; World Art's front-pair mock): pad
   *  u 15 … 19 — x −22 … −18, the façade's centre −20 — facing her down her court's centre line (her spawn u 17). Today's
   *  layout keeps u 5 … 9. */
  gateJourney: { u0: 15, u1: 19 },
  /** The east wall runs from the south wall to this z offset; north of it the east side is open (the channel's way out). */
  eastWallTo: 18,
  /** The strip wall: the 1.5 m of floor-level ground between the pavilion's east face and the rock spine's foot, walled from
   *  her pad's north edge to beyond the pavilion's north face (the lead's ruling: nothing walks round her court), top
   *  floor + 12 (nothing stands on it). */
  stripWall: { u0: 22, v0: 30, u1: 23.5, v1: 42.5 },
  /** The vermilion pavilion (in the annex): a 15.1 m cap. */
  pavilion: { u0: 0, v0: 30, u1: 22, v1: 41.5, h: 15.1 },
  /** The lantern plinths: two kick pairs of 4.2 m decks. */
  plinths: [
    { u0: 1.5, v0: 8, u1: 4, v1: 11.5 },
    { u0: 7, v0: 8, u1: 9.5, v1: 11.5 },
    { u0: 22.5, v0: 4.75, u1: 25, v1: 8.75 },
    { u0: 28, v0: 4.75, u1: 30.5, v1: 8.75 },
  ],
  kickLanes: [
    { u0: 4, v0: 8, u1: 7, v1: 11.5 },
    { u0: 25, v0: 5, u1: 28, v1: 8.5 },
  ],
  lanterns: [
    [12, 11],
    [22, 11],
    [12, 22],
    [22, 22],
  ] as const,
  banners: [
    [2, 28],
    [32, 26],
  ] as const,
  /** Her spawn (yaw π: facing the south gate). */
  boss: { u: 17, v: 22 },
  /** The north opening (the way on), its entrance box (3 m), and the path's exit point. */
  north: { u0: 22, v0: 29.5, u1: 34, v1: 30.5, h: 3 },
  exit: { u: 26, v: 30.3 },
  /** The shrine bell. */
  bell: { u: 25.5, v: 26.6 },
  /** The fort's bounds reach (floor − 1 … decks + 1). */
  extra: { u0: 0, v0: 0, u1: 34, v1: 30 },
  /** The entrance gatehouse's top over the floor (posts and a lintel over the south gate: the shut door has no top). */
  gatehouseTop: 12,
} as const;

export function buildArena2(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const X = (u: number) => P.x0 + u;
  const Z = (v: number) => P.z0 + v;
  const R = (r: { u0: number; v0: number; u1: number; v1: number }) => rectXZ(X(r.u0), Z(r.v0), X(r.u1), Z(r.v1));
  const g = 102;
  const journey = frame.layout !== ASCENT;
  const GU = journey ? A2.gateJourney : A2.gate; // (her gate's pad u: centred on the journey)
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  // court walls 3 m (the thousand gates' rim stands 11 m over the court: a 3 m wall top keeps it out of reach)
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => softWall(b, r, y, 3, 'stone', 'temple-wall', g, line);
  // court walls: the entrance gap (south) in its GATEHOUSE — the walls stop at the posts' outer faces (posts pad x +3 … +5
  // and +9 … +11: no wall face is coplanar with a post's or the lintel's; the posts own the door's edges)
  w(rectXZ(P.x0, P.z0, X(GU.u0) - GATEHOUSE_POST, P.z0 + 0.5));
  w(rectXZ(X(GU.u1) + GATEHOUSE_POST, P.z0, P.x1, P.z0 + 0.5));
  w(rectXZ(P.x0, P.z0 + 0.5, P.x0 + 0.5, P.z1));
  w(rectXZ(P.x1 - 0.5, P.z0 + 0.5, P.x1, Z(A2.eastWallTo)));
  // the vermilion pavilion closes the north-west: its body runs 12.6 m up (the drawn roof sits on it; nothing reaches it)
  // the pavilion: 15.1 m — a CAP nothing stands on or grabs (the last containment review's tightest line: 0.26 m on seed 3
  // by the air arc, 1.79 m by the lip rule from the plinth decks 19.5 m off; now ≥ 4.29 m by the lip rule)
  b.grounded(R(A2.pavilion), y + A2.pavilion.h, 'wood', { tag: 'crimson-pavilion', group: g });
  // two kick pairs of lantern plinths (stone decks 4.2 m, 2.5 × 3.5 m tops, 3 m apart; faces 4 m long: a wall kick needs
  // MOTOR_REACH.wallRun.minWallLength 3.73 m)
  for (const r of A2.plinths) deck(b, R(r), y, 'stone', 'plinth', g, decks);
  // the lantern dais over the channel (the central zone; deck 3 m on four posts), centred on the channel's run
  const ch = channelOf(S);
  // THE CENTRAL LANTERN DAIS IS GONE (the user: "What is the point of the platform in the middle?" — with her channel gone
  // it bridged nothing, it stood 7 m in front of her spawn on her line south, and it was the seat a stand-and-throw player
  // camped on): it is still BUILT, so its five ids (deck and four posts) are taken as before, and then REMOVED — its ids
  // left unused, nothing after it renumbered; not one of her decks; her floor under it is the same flush paving
  {
    const dais = platform(b, (ch.x0 + ch.x1) / 2, ch.z - 0.75, 1.2, 3, g, y - 0.045 + 3);
    const gone = new Set(b.solids.filter((q) => q.group === g && (q === dais || (q.tag === 'pillar' && q.id > dais.id - 5 && q.id < dais.id))).map((q) => q.id));
    for (let k = b.solids.length - 1; k >= 0; k--) if (gone.has(b.solids[k].id)) b.solids.splice(k, 1);
  }
  for (const [lu, lv] of A2.lanterns) b.decorAt('stoneLantern', X(lu), Z(lv), {});
  for (const [bu, bv] of A2.banners) b.decorAt('banner', X(bu), Z(bv), { tag: 'dragon' });
  // (the south torii on the approach: build.ts `arenaApproach`)
  const gate = box3(X(GU.u0), y, P.z0, X(GU.u1), y + DOOR_H, P.z0 + 0.5);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1);
  const boss = bossSpawn(b, 'dragonEmpress', 2, X(A2.boss.u), Z(A2.boss.v), Math.PI, y);
  const seal = frame.seal; // (absolute: the relief's, on this layout)
  registerArena({
    stop: 'A2',
    fortId: 2,
    boss: 'dragonEmpress',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: A2.kickLanes.map((l) => ({ lane: { x0: X(l.u0), z0: Z(l.v0), x1: X(l.u1), z1: Z(l.v1) }, axis: 'z' as const })),
    entry: [X((GU.u0 + GU.u1) / 2), P.z0],
    exit: [X(A2.exit.u), Z(A2.exit.v)],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  const north = box3(X(A2.north.u0), y, Z(A2.north.v0), X(A2.north.u1), y + A2.north.h, Z(A2.north.v1));
  const extra = box3(X(A2.extra.u0), y - 1, Z(A2.extra.v0), X(A2.extra.u1), y + DECK_H + 1, Z(A2.extra.v1));
  // THE ENTRANCE GATEHOUSE (the user: you cannot leave a boss fight): posts either side of the south gate and a lintel to
  // the floor + 12 — the shut door has no top to stand on
  const court3 = box3(court.x0, y, court.z0, court.x1, y + 8, court.z1);
  // (appended LATE: her gatehouse came after main's level was built; added mid-build it renumbered every later solid)
  entranceGatehouse(b, gate, y, y + A2.gatehouseTop, g, court3, true);
  // HER BACK GATE (the user: "a back gate that continues the journey, right now I can just run around it"): seal 2 is the
  // palace's back gate (the assembly's posts, lintel and leaves, untouched — the hard line). A 1.5 m strip of floor-level
  // ground ran beside her pavilion's east face (x −15) under the rock spine, from behind the pavilion to her north
  // opening: the STRIP WALL closes it from her pad's north edge to beyond the pavilion's north face, and the REAR WEST WING
  // runs on from it to the seal's west post along the seal's south face — both sheer, their tops at the seal's lintel top
  // (floor + 12: nothing reaches them), so the only way to the seal is through her court's north opening.
  // JOURNEY ONLY (the lead's ruling): today's layout is the launch's fallback level and has no such strip — her exterior
  // pieces stand only on the journey's frame; her ward and gatehouse stand on both, and her fight floor is identical.
  const strip = R(A2.stripWall);
  if (journey) {
    b.grounded(strip, y + A2.gatehouseTop, 'stone', { tag: 'palace-wall', group: g });
    const backWing = rearWing(seal, strip.x1, Z(A2.pavilion.v0), Z(A2.stripWall.v1), y);
    // (the wings' top: ONE NAMED HEIGHT, A2P.wing.h — floor + 12, the gatehouse's and the back gate's lintel's: the lead's
    // ruling (A); at floor + 15 the west wing's top would stand 5 m under the terrain coder's rim at 50 with no gap: the
    // rear tower's way onto the rim again — only if the rim's crest stands ≥ floor + 25.83 within reach may it go to 15)
    if (backWing) b.grounded(backWing, y + A2P.wing.h, 'stone', { tag: 'palace-wall', group: g });
    // THE EAST WING (World Art's axis spec): from the seal's east post's outer face (1 m outside the seal box) to x + 3, on
    // the seal's depth — a single grounded box, top as the west wing's; appended LATE (rank 4: after everything, the
    // galleries included) so nothing renumbers
    if (seal) {
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      const r = rectXZ(r3(seal.max.x + 1), r3(seal.min.z), r3(X(A2P.wing.eastU1)), r3(seal.max.z));
      const top = r3(y + A2P.wing.h);
      LATE_SOLIDS.push({ box: box3(r.x0, Math.min(b.terrainRange(r).min, top) - 0.6, r.z0, r.x1, top, r.z1), material: 'stone', tag: 'palace-wall', group: g, rank: 4 });
    }
  }
  // A PALACE, NOT A FORT (the user: "make it more of a palace like fort, since she is an empress"): structure only where it
  // costs nothing in the fight — outside her fight floor and its walls' ward line, every top out of reach (World Art dresses
  // them: red lacquer, gold, tiled tiers, lanterns; its roofs and eaves above the tops are drawing only)
  if (journey) palace(b, frame, gate, seal, y, g); // (JOURNEY ONLY, the lead's ruling: today's is the fallback level)
  const fort: FortWithLeaves = fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [gate, north], boss.id, gate, [extra], seal ? [seal] : [], { x: X(A2.bell.u), z: Z(A2.bell.v) });
  // HER WARD (fire; `Fort.wards`): four slabs 0.4 m outside the fort's bounds, the floor − 3 to the floor + 14,
  // butt-jointed, over the open east side (z 18 … 30, where the channel runs out of her court toward the thousand gates)
  // and the north exit to leg 3; split round the gatehouse, which closes the door's span to the floor + 12, and round the
  // vermilion pavilion, whose 15.1 m body closes the north-west itself (no slab runs through it). Each slab reaches 0.5 m
  // under the lowest ground or water bed along it (`floorAt`: nothing swims or dives under a ward).
  const house = box3(gate.min.x - GATEHOUSE_POST, y - 1, gate.min.z - 0.4, gate.max.x + GATEHOUSE_POST, y + A2.gatehouseTop, gate.max.z);
  const pav = R(A2.pavilion);
  const pavilion = box3(pav.x0, y, pav.z0, pav.x1, y + A2.pavilion.h, pav.z1);
  const slabs = wardsOf(fort.bounds, y, [house], (x, z) => b.th(x, z));
  // OVER THE GATEHOUSE: the slab the split left open between the gatehouse's top (floor + 12) and the ward's (+ 14)
  const south = slabs.find((q) => q.max.z <= fort.bounds.min.z + 1e-6 && q.max.x <= house.min.x + 1e-6);
  if (south) slabs.push(box3(house.min.x, house.max.y, south.min.z, house.max.x, south.max.y, south.max.z));
  // the pavilion and the strip wall close the slab's span through them (a slab inside a solid would be a box in a box)
  const closers = journey ? [pavilion, box3(strip.x0, y, strip.z0, strip.x1, y + A2.gatehouseTop, strip.z1)] : [pavilion];
  let ws = slabs;
  for (const c of closers)
    ws = ws.flatMap((s) => {
      const through = s.min.z < c.max.z - 1e-6 && s.max.z > c.min.z + 1e-6 && s.min.x < c.max.x - 1e-6 && s.max.x > c.min.x + 1e-6;
      if (!through) return [s];
      const out: typeof s[] = [];
      if (s.min.x < c.min.x - 1e-6) out.push(box3(s.min.x, s.min.y, s.min.z, c.min.x, s.max.y, s.max.z));
      if (s.max.x > c.max.x + 1e-6) out.push(box3(c.max.x, s.min.y, s.min.z, s.max.x, s.max.y, s.max.z));
      return out;
    });
  // OVER THE STRIP WALL: the slab the split left open between its top (floor + 12) and the ward's (+ 14)
  const northSlab = slabs.find((q) => q.min.z >= fort.bounds.max.z - 1e-6 && q.min.x < strip.x1 - 1e-6 && q.max.x > strip.x0 + 1e-6);
  if (journey && northSlab) ws.push(box3(strip.x0, y + A2.gatehouseTop, northSlab.min.z, Math.min(strip.x1, northSlab.max.x), northSlab.max.y, northSlab.max.z));
  fort.wards = ws;
  // WHERE A PLAYER COUNTS AS INSIDE FOR THE SEAL (`Fort.sealInside`, the lead's ruling): her fort's own footprint — her
  // walls' OUTER faces west, east and south (x −37 … −3, z from 0 today) and on the north, where only her fire wall stands,
  // her bounds' edge (z 31) — everything inside her fire-wall line. Her 3 m wall tops and her doorway's line are "in": a
  // player who hops onto a wall top mid-fight stays inside (her coder's engage fix reads this box as her "in" area with a
  // time leash, and her meteor marks a wall-top camper). It contains her courtyard and overlaps no fire wall (they stand
  // 0.4 m outside her bounds: each touches it face to face). Her courtyard stays her arena. Both layouts.
  fort.sealInside = box3(fort.bounds.min.x, fort.courtyard.min.y, fort.bounds.min.z, fort.bounds.max.x, fort.courtyard.max.y, fort.bounds.max.z);
  return fort;
}

/** The rear west wing: from the strip wall's east face to the seal's west post (1 m outside the seal box), along the seal's
 *  south face, 1 m deep — when the seal stands in the band beside the strip wall (the journey's layout); else none. */
export function rearWing(seal: { min: { x: number; z: number }; max: { x: number; z: number } } | null, pavX1: number, pavZ0: number, pavZ1: number, _y: number) {
  if (!seal) return null;
  const x1 = seal.min.x - 1; // (the seal's west post's outer face: the assembly's posts are 1 m wide)
  if (!(x1 > pavX1 + 1) || seal.min.z < pavZ0 - 1e-6 || seal.min.z > pavZ1 + 1e-6) return null;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  // (the back-gate pick, World Art's axis spec: the wing runs 1.499 m further south, to z 249.9 on the journey, so the
  // wall reads as one face with the gate in it — same x, the seal's south face line and its posts untouched)
  return rectXZ(pavX1, r3(r3(seal.min.z) - A2P.wing.south), r3(x1), r3(seal.min.z + 1));
}

/** The palace's structure (A2P, pad-relative; World Art's agreed box list). Every top is out of reach: the crowns stand on
 *  the gatehouse (floor + 12) and the back gate's lintel up to floor + 16; the corner towers rise sheer to floor + 14 and
 *  are 3.6 m wide (under the 3.73 m a wall run needs); the forecourt's courses step up from the approach to the floor's
 *  level. Each stands ≥ 0.1 m apart from her walls, their posts and her ward's slabs (no coplanar faces, nothing in a ward). */
export const A2P = {
  /** The front crown: on the gatehouse's posts and lintel, inside the ward's plane (pad v ≥ 0). */
  crownFront: { v0: 0, v1: 0.5, h0: 12, h1: 16 }, // (v1 0.5: it seats fully on the gatehouse's lintel — World Art's façade)
  /** The back crown: on the back gate's (seal 2's) posts and lintel, the same footprint, floor + 12 … 16. */
  crownBack: { h0: 12, h1: 16 },
  /** The BACK GATE's WINGS (World Art's axis spec): their top (floor + h) — ONE number for both; how far the west wing runs
   *  south of the seal's south face (m); the east wing's east end (pad u: x + 3 on the journey). */
  wing: { h: 12, south: 1.499, eastU1: 40 },
  /** Corner towers outside the south corners (u/v of their near corner's outside; 3.6 m square), top floor + 14. */
  tower: { size: 3.6, gap: 0.5, h: 14 },
  /** The forecourt before the front gate: two courses, the upper at the floor's level, the lower 0.35 m below it. */
  /** The forecourt before the front gate: two courses either side of the gate's approach lane (pad u 4.4 … 9.6: the
   *  journey's road), the upper at the floor's level, the lower 0.35 m below it. */
  // (centred with her gate, + 10: World Art's front-pair mock — the approach lane pad u 14.4 … 19.6)
  terrace: { wings: [{ u0: 11, u1: 14.4 }, { u0: 19.6, u1: 23 }], upperWings: [{ u0: 13.1, u1: 14.4 }, { u0: 19.6, u1: 20.9 }], upper: { v0: -2.15, v1: -0.5 }, lower: { v0: -3.15, v1: -2.15, drop: 0.35 } },
  /** WORLD ART's FAÇADE (the user approved it), grounded stone, pad u/v: the GALLERIES (top floor + 7.8) round her walls'
   *  outside — west, east, and the south either side of her gatehouse — and two REAR TOWERS (top floor + 17.64). */
  // (the two SOUTH galleries split evenly either side of the centred gatehouse: 13.5 m each — x −37.5 … −24, −16 … −2.5)
  gallery: { on: true as boolean, h: 15, boxes: [[-2.97, -0.53, -0.5, 27.7], [34.53, 36.97, -0.5, 27.7], [-0.5, 13, -1.82, -0.54], [21, 34.5, -1.82, -0.54]] as const },
  rearTower: { on: false as boolean, h: 17.64, boxes: [[-4.1, -0.5, 27.7, 31.3], [34.5, 38.1, 27.7, 31.3]] as const },
} as const;

function palace(b: LevelBuilder, frame: ArenaFrame, gate: Box3, seal: Box3 | null, y: number, g: number): number {
  const P = frame.stop.pad!;
  const X = (u: number) => P.x0 + u;
  const Z = (v: number) => P.z0 + v;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const n0 = b.solids.length;
  const P2 = GATEHOUSE_POST;
  // the front crown: the gatehouse's span (posts and lintel), from its top (floor + 12) to floor + 16
  b.solid(box3(gate.min.x - P2, r3(y + A2P.crownFront.h0), Z(A2P.crownFront.v0), gate.max.x + P2, r3(y + A2P.crownFront.h1), Z(A2P.crownFront.v1)), 'stone', { tag: 'palace-crown', group: g });
  // the back crown: on seal 2's posts (1 m outside the seal box) and lintel — the seal, posts and lintel untouched
  if (seal && seal.max.y <= y + A2P.crownBack.h0 + 1e-6)
    b.solid(box3(r3(seal.min.x - 1), r3(y + A2P.crownBack.h0), r3(seal.min.z), r3(seal.max.x + 1), r3(y + A2P.crownBack.h1), r3(seal.max.z)), 'wood', { tag: 'palace-crown', group: g });
  // the corner towers, outside the south corners: clear of the walls' end posts and the ward's slabs (0.4 m outside)
  const T = A2P.tower;
  const zs = r3(P.z0 - 0.4 - 0.1); // (south of the south ward slab, 0.1 m apart)
  b.grounded(rectXZ(r3(P.x0 - 0.4 - 0.1 - T.size), r3(zs - T.size), r3(P.x0 - 0.4 - 0.1), zs), r3(y + T.h), 'stone', { tag: 'palace-tower', group: g });
  b.grounded(rectXZ(r3(P.x1 + 0.4 + 0.1), r3(zs - T.size), r3(P.x1 + 0.4 + 0.1 + T.size), zs), r3(y + T.h), 'stone', { tag: 'palace-tower', group: g });
  // the forecourt: two courses either side of the gate's approach lane (the road arrives at the floor's level in the lane;
  // each course's step ≤ the 0.4 m step-up from the approach's ground)
  const t = A2P.terrace;
  t.wings.forEach((w, k) => {
    const up = t.upperWings[k]; // (the upper course trimmed clear of the south galleries: World Art's façade)
    b.grounded(rectXZ(X(up.u0), Z(t.upper.v0), X(up.u1), Z(t.upper.v1)), r3(y), 'stone', { tag: 'palace-terrace', group: g });
    b.grounded(rectXZ(X(w.u0), Z(t.lower.v0), X(w.u1), Z(t.lower.v1)), r3(y - t.lower.drop), 'stone', { tag: 'palace-terrace', group: g });
  });
  // THE GALLERIES AND REAR TOWERS: appended LATE (rank 3, after every other solid of the level) — nothing renumbered
  const late = (u0: number, u1: number, v0: number, v1: number, h: number, tag: string) => {
    const r = rectXZ(r3(X(u0)), r3(Z(v0)), r3(X(u1)), r3(Z(v1)));
    const top = r3(y + h);
    LATE_SOLIDS.push({ box: box3(r.x0, Math.min(b.terrainRange(r).min, top) - 0.6, r.z0, r.x1, top, r.z1), material: 'stone', tag, group: g, rank: 3 });
  };
  // (the GALLERIES are held — the lead's ruling: at floor + 7.8 a gallery top stands against her front towers and beside her
  // gatehouse and opened a way round her before her fight; their height goes to the user: low arcades or tall galleries)
  if (A2P.gallery.on) for (const [u0, u1, v0, v1] of A2P.gallery.boxes) late(u0, u1, v0, v1, A2P.gallery.h, 'palace-gallery');
  // (the REAR TOWERS are held — the lead's ruling on the real player: after her defeat the pavilion's west end chains to the
  // west rear tower and it to the terrain coder's west rim at 50, which main gives no way onto; they come back only as tops
  // nobody can stand on. They were the last solids appended, so leaving them out renumbers nothing.)
  if (A2P.rearTower.on) for (const [u0, u1, v0, v1] of A2P.rearTower.boxes) late(u0, u1, v0, v1, A2P.rearTower.h, 'palace-tower');
  return b.solids.length - n0;
}
