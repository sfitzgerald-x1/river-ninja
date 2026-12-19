// ARENA 1 (A1) — the world coder. Built from its frame (`ArenaFrame`, arenaKit.ts); step S keeps today's absolute
// coordinates (`todayOnly`), the parallel step makes them relative to `frame.stop`.
import type { SolidMaterial } from '../../core/contract';
import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';
import { bridge, vinedBlock } from '../structures';
import { rectXZ } from '../terrain';


import { bossSpawn, fortRecord, registerArena, todayOnly, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';

/** The OPEN forts (no gate: the King's ruined fort, by the user's ruling) and their resume shrine's designated stands —
 *  the barracks' west room, inside the east gate: out of every archer post's sight (its walls cut each line), ≥ 2 m
 *  outside the King's court, beyond his seated henchmen's reach (the lead's ruling ii). */
export const OPEN_FORTS: readonly number[] = [1];
export const OPEN_FORT_SHRINE_SPOTS: Record<number, readonly { x: number; z: number }[]> = { 1: [{ x: -10.4, z: -158.9 }, { x: -10.9, z: -159.2 }, { x: -10, z: -158.6 }] };

/** THE KING'S BENCH FIXTURES (src/mechanics/bandit/ascent.ts, local + (0, 6, −140); the bandit coder's table): rect and
 *  top over the floor. The fort keeps each exactly (the stockade, the hall's deck and pier, the barricades). */
export const FORT_BENCH: readonly { what: string; x0: number; z0: number; x1: number; z1: number; h: number }[] = [
  { what: 'west palisade (south)', x0: -15, z0: -155, x1: -14.4, z1: -144, h: 3.5 },
  { what: 'west vault stretch', x0: -15, z0: -144, x1: -14.4, z1: -136, h: 3.2 },
  { what: 'west palisade (north)', x0: -15, z0: -136, x1: -14.4, z1: -125, h: 3.5 },
  { what: 'south palisade (west of the gap)', x0: -14.4, z0: -155, x1: -2.5, z1: -154.4, h: 3.5 },
  { what: 'south palisade (east of the gap)', x0: 2.5, z0: -155, x1: 6, z1: -154.4, h: 3.5 },
  { what: 'south vault stretch', x0: 6, z0: -155, x1: 10, z1: -154.4, h: 3.2 },
  { what: 'south palisade (east)', x0: 10, z0: -155, x1: 14.4, z1: -154.4, h: 3.5 },
  { what: 'the watch deck (the well-house base)', x0: 0, z0: -142.4, x1: 2.4, z1: -140, h: 3.5 },
  { what: 'the kick block (the hall pier)', x0: 5.4, z0: -142.4, x1: 6.6, z1: -140, h: 3.5 },
  { what: 'crate (−12, −151)', x0: -12, z0: -151, x1: -10, z1: -149, h: 2.2 },
  { what: 'crate (6, −149)', x0: 6, z0: -149, x1: 8.5, z1: -147, h: 1.6 },
  { what: 'crate (2, −131)', x0: 2, z0: -131, x1: 3.6, z1: -129.4, h: 1.2 },
  { what: 'crate (−14.4, −134)', x0: -14.4, z0: -134, x1: -12, z1: -132, h: 2 },
];
/** The fort's ways in and out for a walking body (the King's chase): the collapsed gatehouse's passage, the north breach. */
export const FORT_OPENINGS: readonly { name: string; x0: number; z0: number; x1: number; z1: number; axis: 'x' | 'z' }[] = [
  // (the passage's outer half drops to the river at the teeter bank: past x 16 the way on is the toll bridge, 3.2 m)
  { name: "the gatehouse's passage", x0: 13, z0: -147.5, x1: 15, z1: -142.5, axis: 'x' },
  { name: 'the north breach', x0: -6, z0: -123.2, x1: 2, z1: -114.8, axis: 'z' },
];
/** Each archer post's own way up from the court floor (driven with the real player: src/poc/world/fortRoutes.test.ts):
 *  [x, z, move] legs; the post (x, z, top over the floor). */
export type FortLeg = [number, number, 'walk' | 'jumpUp' | 'climb'];
export const FORT_ROUTES: readonly { name: string; post: { x: number; z: number; top: number }; legs: readonly FortLeg[] }[] = [
  { name: "the NE tower's broken stair", post: { x: 13.5, z: -120.5, top: 10 }, legs: [[5.5, -131.5, 'walk'], [9.1, -130.6, 'walk'], [9.1, -127.6, 'jumpUp'], [9.1, -124.8, 'jumpUp'], [9.1, -121.6, 'jumpUp'], [5.5, -119.3, 'jumpUp'], [8.4, -119.3, 'jumpUp'], [11.2, -119.6, 'jumpUp'], [13.5, -120.5, 'walk']] },
  { name: "the north breach's broken stair to the west walk", post: { x: -22, z: -134, top: 6 }, legs: [[-4, -129, 'walk'], [-6.7, -127, 'walk'], [-6.7, -124.7, 'jumpUp'], [-6.7, -122.9, 'jumpUp'], [-6.7, -121.1, 'jumpUp'], [-7.6, -119.3, 'jumpUp'], [-17, -119.3, 'walk'], [-20.5, -121.5, 'walk'], [-22.7, -126.5, 'walk'], [-22.7, -131, 'walk'], [-22, -134, 'walk']] },
  { name: "the vine on the gatehouse's south stub", post: { x: 15, z: -148.4, top: 7.5 }, legs: [[10, -149, 'walk'], [12.9, -150.2, 'walk'], [14.9, -150.2, 'climb'], [15, -148.4, 'walk']] },
  { name: 'the fallen SW tower section to the west walk', post: { x: -22, z: -134, top: 6 }, legs: [[-10, -127, 'walk'], [-16.6, -124.6, 'walk'], [-17.6, -132, 'walk'], [-17.6, -142.5, 'walk'], [-20, -144.6, 'walk'], [-20, -147.2, 'jumpUp'], [-20, -150.7, 'jumpUp'], [-20, -154.2, 'jumpUp'], [-20, -157.5, 'jumpUp'], [-22.7, -155, 'jumpUp'], [-22.7, -138, 'walk'], [-22, -134, 'walk']] },
];
/** PREPARED, NOT WIRED (the lead, pending the captain's answer on a shrine's activation zone): walking in through
 *  either box would arm the Fort shrine — the gatehouse's passage and the north breach's mouth. */
export const FORT_SHRINE_ACTIVATION: readonly { name: string; x0: number; z0: number; x1: number; z1: number }[] = [
  // (MEASURED with live enemies, the captain's Sol read of #289: the King engages at the courtyard's edge, x 14, coming in
  // by the gate, and by SIGHT — his dormant 22 m cone through the breach — at z −112.4 … −113.6 coming in by the breach;
  // each zone's far edge is ≥ 4 m beyond its engage line: the bridge x 18.5 … 22.5; the breach's approach, both
  // causeway sides, out to z −108)
  // (and on over the whole deck to the road past its east abutment — the lead: almost everyone who ends up on the river
  // margin left the road at the bridge)
  { name: 'the toll bridge before the gatehouse, the whole deck (4.5 m outside the court)', x0: 18.5, z0: -147.5, x1: 31, z1: -142.5 },
  { name: "the north breach's approach, both causeway sides (4.4 m beyond his sight line)", x0: -11, z0: -123.2, x1: 6.5, z1: -108 },
];
/** The court's sight rule (the lead's): of the court's 1 m grid at chest height, ≤ 10 % seen by all three posts, ≤ 15 %
 *  by none. */
/** The King's floor (the lead's ruling): inside his courtyard box no solid stands over this except a bench fixture or a
 *  perimeter piece; the hall's fallen walls lie at it (their foundation course). */
export const FORT_HALL_FOUNDATION = 0.25;
/** The perimeter pieces that may reach into his courtyard box (measured free by the bench: the stockade, the gatehouse's
 *  inner faces, its vine, the arch's springers, the corner stair, the wall posts). */
export const FORT_COURT_PERIMETER_TAGS: readonly string[] = ['palisade', 'wall-post', 'gatehouse', 'arch-springer', 'vine', 'stair'];
/** The fort parts on his floor the bench measured as FREE besides the fixtures: the hall's north face toward the court
 *  (the bandit coder's per-wall bench: 19 of 40 with it, 18 without the ruin's other walls changing). */
export const FORT_COURT_FREE: readonly { what: string; x0: number; z0: number; x1: number; z1: number }[] = [
  { what: "the hall's north face, west of the door", x0: -9.3, z0: -142.4, x1: -6.5, z1: -140 },
  { what: "the hall's north face, by the door", x0: -6.5, z0: -142.4, x1: -4, z1: -140 },
];
/** THE THREE POST ARCHERS — OFF for now (the captain's decision: the fort lands without them while the combat coder's
 *  throttle is benched; they return with one line). The posts and their climbs are built either way;
 *  `buildAscent(seed, { postArchers: true })` builds them on (fort.test keeps them checked). */
export const FORT_POST_ARCHERS = false;
/** The King's starting henchmen (MIRRORED from the bandit module's `henchmen.start`: his fight is tuned on three). */
export const KING_HENCHMEN_START = 3;
// (the lead, after the hall follow-up: "seen by all three posts" reads ≤ 15 % on this floor — under the archers pick only
// ONE post draws at a time per fort, and none at a player within 8 m of the engaged King, so triple coverage no longer
// multiplies arrows; the archers-on bench row decides whether it is revisited)
export const FORT_COVER = { allMax: 15, noneMax: 15, hideMax: 10 } as const;
/** The Bandit King's reach (the bandit coder's rules): his chop-leap lands on a flat top his 1.6 m footprint fits, at most
 *  3.5 m above his feet (`KING_AI.leapMaxRise`), within about 12 m; he walks only ≤ 0.4 m steps. */
export const KING_REACH = { foot: 1.6, rise: 3.5, leap: 12 } as const;

/** What each arena declares for its validator (ascent/validate.ts). */

// ------------------------------------------------------------------------------------------------ A1
/** The Bandit King's toll camp on the river bank: a 3.5 m palisade (W, S, N; 3.2 m at the two vault points), the river
 *  bank as its east side, the toll bridge's gate, tents, cook fires, a kick pair of crate decks, the central platform. */
export function buildArena1(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  todayOnly(frame, 'A1');
  // THE RUINED FORT (greybox; the user: "a more fort style layout but with walls that have crumbled in certain regions";
  // the lead's b36f782e). A stone curtain round the King's tuned court, ruined in four named places, with the bandits'
  // timber stockade inside it standing exactly where his bench fixture's palisade, deck, kick block and crates stood
  // (src/mechanics/bandit/ascent.ts, local + (0, 6, −140)). No `Fort.gate`.
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const g = 101;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const st = (x0: number, z0: number, x1: number, z1: number, h: number, tag = 'fort-wall', mat: SolidMaterial = 'stone') => b.grounded(rectXZ(x0, z0, x1, z1), Math.round((y + h) * 1000) / 1000, mat, { tag, group: g });
  const WALK = 6, PARA = 7;
  // --- the curtain: wall-walk at +6 behind a +7 outer parapet (2 m thick: 1.4 m walk + 0.6 m parapet)
  const curtain = (x0: number, z0: number, x1: number, z1: number, outer: 'x0' | 'x1' | 'z0' | 'z1') => {
    st(x0, z0, x1, z1, WALK);
    const q = { x0, z0, x1, z1 };
    if (outer === 'x0') q.x1 = x0 + 0.6; else if (outer === 'x1') q.x0 = x1 - 0.6; else if (outer === 'z0') q.z1 = z0 + 0.6; else q.z0 = z1 - 0.6;
    b.solid(box3(q.x0, y + WALK, q.z0, q.x1, y + PARA, q.z1), 'stone', { tag: 'fort-parapet', group: g });
  };
  curtain(-24, -156, -22, -124, 'x0'); // west
  st(-22, -135, -20.6, -133, WALK, 'fort-wall'); // the west wall-walk's landing (the archer's level 2 × 1.5 m stand)
  curtain(-18, -120, -6, -118, 'z1'); // north, west of the breach
  curtain(2, -120, 10, -118, 'z1'); // north, east of the breach
  curtain(-18, -162, 10, -160, 'z0'); // south (behind the barracks; no opening: the lead's ruling)
  // MERLONS (the strongest "fort" cue): 1 m boxes every 2 m on the outer parapets (+7 … +7.8) and round the tower tops
  // — none within 33 m of seal 1's line (−38, −101): nothing new to launch from near the hard line
  const nearSeal = (x: number, z: number) => Math.hypot(x + 38, z + 101) < 33 || z > -126;
  // MERLONS as ONE CAP PER STRETCH (+0.8 over the parapet or tower top; World Art draws the merlons on it), clipped
  // south of z −126: nothing new to launch from near seal 1's escarpment (the order check found a north merlon did)
  const merlons = (x0: number, z0: number, x1: number, z1: number, base: number) => {
    const zz1 = Math.min(z1, -126);
    if (zz1 - z0 < 0.5 || nearSeal((x0 + x1) / 2, (z0 + zz1) / 2)) return;
    b.solid(box3(x0, y + base, z0, x1, y + base + 0.8, zz1), 'stone', { tag: 'merlons', group: g });
  };
  merlons(-24, -156, -23.4, -124, PARA); // west parapet
  // (none on the north curtain or the NE tower's north side: ~10 m from A1's escarpment, a merlon top there is a
  // launch onto the shelf past seal 1 — the order check found it)
  merlons(-18, -162, 10, -161.4, PARA); // south
  merlons(10, -162, 16, -161.4, 9); merlons(15.4, -161.4, 16, -156, 9); merlons(10, -161.4, 10.6, -156, 9); merlons(10.6, -156.6, 15.4, -156, 9); // SE tower

  // (b) THE NORTH BREACH x −6 … 2: rubble spilling both ways (≤ 30°: 0.4 m risers on 0.8 m treads)
  for (let k = 0; k < 4; k++) {
    st(-6, -120 - 0.8 * (k + 1), 2, -120 - 0.8 * k, 1.6 - 0.4 * k, 'rubble');
    st(-6, -118 + 0.8 * k, 2, -118 + 0.8 * (k + 1), 1.6 - 0.4 * k, 'rubble');
  }
  st(-6, -120, 2, -118, 1.6, 'rubble');
  // --- the corner towers
  st(10, -124, 16, -118, 10, 'fort-tower'); // NE: the tower post (+10)
  st(10, -162, 16, -156, 9, 'fort-tower'); // SE (+9)
  st(-24, -124, -18, -118, 6, 'fort-tower'); // NW: wall height (seal 1's line is 26 m off)
  // (c) THE SW TOWER broken at half height; its upper half lies fallen along the west ward as one long section
  st(-24, -162, -18, -156, 4.8, 'fort-tower'); // (broken at 4.8: 1.2 m over the fallen section's top step and under the walk)
  st(-22, -156, -18, -152.5, 3.6, 'fallen-section'); // (its full width, lying north from the stump's foot, sinking; 3.6: above the King's 3.5 m leap from the floor)
  st(-22, -152.5, -18, -149, 2.3, 'fallen-section');
  st(-22, -149, -18, -145.5, 1.2, 'fallen-section');
  // (a) THE GATEHOUSE, arch collapsed: two flanking stubs of different heights astride the bridge's end, rubble between
  // south stub: the gatehouse post (+7.5), its vine INLAID on its inner (west) face (the archer's way up)
  vinedBlock(b, rectXZ(14, -152, 18, -147.5), y + 7.5, 'stone', { tag: 'gatehouse', group: g }, [{ side: '-x', a0: -150.4, a1: -150 }]);
  st(14, -142.5, 18, -138, 3.9, 'gatehouse'); // north stub (3.9: the south stub's post rises 3.6 over it — above the King's 3.5 m leap)
  // the fallen arch's SPRINGERS: a corbelled stub on each stub's passage face reaching 1 m toward the other
  b.solid(box3(14, y + 4, -147.5, 18, y + 5, -146.5), 'stone', { tag: 'arch-springer', group: g });
  b.solid(box3(14, y + 2.9, -143.5, 18, y + 3.9, -142.5), 'stone', { tag: 'arch-springer', group: g });
  // the arch's rubble heap in the passage (≤ 0.4 m: a body walks over it)
  // the passage's paving (flush with the bridge's deck: the terrain falls toward the bank under it), the arch's rubble on it
  b.solid(box3(14, y - 0.4, -147.5, 16, y + 0.02, -142.5), 'stone', { tag: 'paving', group: g });
  b.solid(box3(14.6, y + 0.02, -147.5, 15.9, y + 0.42, -146.5), 'stone', { tag: 'rubble', group: g });
  b.solid(box3(14.6, y + 0.02, -143.5, 15.9, y + 0.37, -142.5), 'stone', { tag: 'rubble', group: g });
  // (d) THE EAST BANK: a low jagged stretch on the lip, undermined (stepped +3.5 / +2.5, +2); open to the teeter elsewhere
  st(15, -138, 16.2, -136, 3.5, 'fort-wall');
  st(15, -136, 16.2, -134, 2.5, 'fort-wall');
  st(15, -129, 16.2, -124, 2, 'fort-wall');
  // --- the gutted barracks against the south curtain (walls +4.5, no roof; two door gaps ≥ 2.5 m in its north wall)
  st(-12, -160, -11.4, -157.2, 4.5, 'barracks');
  st(8, -160, 8.6, -157.2, 4.5, 'barracks');
  st(-12, -157.2, -2.5, -156.6, 4.5, 'barracks');
  st(2.5, -157.2, 8.6, -156.6, 4.5, 'barracks'); // its door x −2.5 … 2.5, in line with the stockade's south gap (the spur to the Fort shrine in its west room: no post sees in)
  // --- the wall-run route (the user's "places where wall-running is the obvious move"): the north curtain's inner face
  // between two buttresses (x −17.4 and −8), a straight 9.4 m run line over a 3 m sprint lane, to the BROKEN STAIR at
  // the breach's west lip: its lower flight is gone; the upper landing (+2.5) climbs by +1.2 steps to the wall-walk
  st(-18, -121, -17.4, -120, 6, 'buttress');
  st(-8, -121, -7.4, -120, 6, 'buttress');
  st(-7.4, -125.4, -6, -123.6, 1.5, 'stair'); // (1.5 m rises on ≈ 1.8 m treads: a body jumps up each with a run-up)
  st(-7.4, -123.6, -6, -121.8, 3, 'stair');
  st(-7.4, -121.8, -6, -120, 4.5, 'stair');
  // the NE tower's broken stair (the tower post's way up): steps against its west face (+1.2, +2.4, +3.6) onto the
  // north wall-walk (+6), then a landing on the walk (+8) and the tower's top (+10)
  st(8.2, -128.4, 10, -125.6, 1.5, 'stair'); // (1.5 m rises on 2.8 m treads, 1.8 m wide: a body jumps up each)
  st(8.2, -125.6, 10, -122.8, 3, 'stair');
  st(8.2, -122.8, 10, -120, 4.5, 'stair');
  b.solid(box3(7.6, y + WALK, -120, 10, y + 8, -118.6), 'stone', { tag: 'stair', group: g }); // the landing on the wall-walk (2.4 m long)
  // --- the bandits' timber stockade: the bench fixture's palisade lines (+3.5) with its two vault stretches (+3.2)
  const pal = (x0: number, z0: number, x1: number, z1: number, h = 3.5) => { st(x0, z0, x1, z1, h, 'palisade', 'wood'); line.push({ x0, z0, x1, z1 }); };
  pal(-15, -155, -14.4, -144); pal(-15, -144, -14.4, -136, 3.2); pal(-15, -136, -14.4, -125); // west
  pal(-14.4, -155, -2.5, -154.4); pal(2.5, -155, 6, -154.4); pal(6, -155, 10, -154.4, 3.2); pal(10, -155, 14.4, -154.4); // south (its old gate gap x −2.5 … 2.5 stays open)
  // THE OLD INNER HALL, one ruined building (a U open to the east): its NORTH wall runs along z −142.4 … −140 — the
  // bench fixture's two tuned blocks ARE its broken pieces: the well-house base (x 0 … 2.4, +3.5) and the surviving
  // NE corner pier (x 5.4 … 6.6, +3.5, the kick block), the 3 m between them the fallen bay (the kick pair's gap, open
  // at the ground); a door gap x −4 … 0; its WEST wall (x −9.3 … −8.7) meets it in a real corner; its SOUTH wall
  // crumbles eastward in three steps (+4.5 / +3 / +1.5), rubble at its foot
  // (HIS FLOOR — the lead's ruling after the bandit coder's per-wall bench, average player, archers off: the hall's NORTH
  // FACE toward the court stands, free (19 of 40 against 18); its WEST WALL (→ 23) and its SOUTH RUN with the rubble
  // (→ 22) — the walls his charges ended on, the player stalled behind — are fallen to their FOUNDATION COURSE, ≤ 0.25 m:
  // the U still reads from the court by its standing north face, its plan on the ground; a roll, a charge and a step pass)
  const FOUND = FORT_HALL_FOUNDATION;
  st(-9.3, -142.4, -6.5, -140, 5.5, 'hall-wall'); // north wall, west of the door, crumbling toward it (free: stands)
  st(-6.5, -142.4, -4, -140, 4.5, 'hall-wall');
  st(-4, -142.2, 0, -140.2, 0.25, 'hall-sill'); // the door's threshold (walkable)
  decks.push(st(0, -142.4, 2.4, -140, 3.5, 'hall-wall').id); // the well-house base (bench: the watch deck)
  st(5.4, -142.4, 6.6, -140, 3.5, 'hall-pier'); // the corner pier (bench: the kick block — a kick face, not a deck)
  st(-9.3, -149, -8.7, -142.4, FOUND, 'hall-foundation'); // west wall (was 5.5)
  st(-8.7, -149, -2.5, -148.4, FOUND, 'hall-foundation'); // south wall (was crumbling 4.5 / 3 / 1.5)
  st(-4.5, -149.9, -3.3, -149, 0.2, 'rubble'); // fallen stones at the south wall's outer foot (≤ 0.25)
  st(-3.3, -149.7, -2.3, -149, 0.15, 'rubble');
  // the well itself: a low stone KERB ring beside the well-house base (≤ 0.25 m: never a wall in his fight)
  // (south of the well-house base, out of the clear circle and the charge lanes; 0.9 m clear of the base)
  st(0.4, -145.2, 2, -144.95, FOUND, 'well'); st(0.4, -143.55, 2, -143.3, FOUND, 'well');
  st(0.4, -144.95, 0.65, -143.55, FOUND, 'well'); st(1.75, -144.95, 2, -143.55, FOUND, 'well');
  // the bandits' timber barricades (the bench crates: same footprints and heights)
  st(-12, -151, -10, -149, 2.2, 'barricade', 'wood');
  st(6, -149, 8.5, -147, 1.6, 'barricade', 'wood');
  st(2, -131, 3.6, -129.4, 1.2, 'barricade', 'wood');
  st(-14.4, -134, -12, -132, 2, 'barricade', 'wood');
  b.decorAt('campfire', -2, -146, { scale: 1 });
  b.decorAt('house', -6.5, -128.5, { yaw: 0.2, scale: 0.8, tag: 'bandit-tent' });
  b.decorAt('banner', 14.4, -147.9, { yaw: -Math.PI / 2 });
  { const bn = b.decor[b.decor.length - 1]; bn.pos.y = y + 7.5; } // (on the south stub's top, at its inner north-west corner)
  // the toll bridge (unchanged)
  // (the river beside the gatehouse: water x 18.3 … ≈ 26 under it; the far bank level with the deck from x 28)
  bridge(b, { axis: 'x', from: P.x1, to: 29, at: -145, width: 3.2, deckY: y + 0.02, group: 2001, pillarEvery: 4.3 });
  // (the bench court's: ±14.4 about (0, −140) — the box reaches the stockade's inner faces, so his charge ends IN the wall:
  // the stun, his main punish window; at ±14 it stopped 1.2 m short in a plain recovery — the bandit coder's bench)
  const court = rectXZ(-14.4, -154.4, 14.4, -125.6);
  const boss = bossSpawn(b, 'banditKing', 1, 4, -134, 0, y);
  const seal = frame.seal;
  registerArena({
    stop: 'A1',
    fortId: 1,
    boss: 'banditKing',
    floorY: y,
    clearRadius: 7, // what the King's bench court holds (src/mechanics/bandit/ascent.ts; the user's "build it as shown")
    chargeLanes: [
      { rect: { x0: -14.4, z0: -137.25, x1: 15, z1: -134.75 }, axis: 'x', end: -1 },
      { rect: { x0: 10.5, z0: -154.4, x1: 13, z1: -126 }, axis: 'z', end: -1 },
    ],
    kickPairs: [],
    entry: [P.x1, -145],
    exit: [-2, -127], // (where the road leaves the court for the north breach)
    seal,
    perimeter: line,
    decks,
    roofed: false,
    open: true,
  });
  return fortRecord(
    b,
    1,
    "The Bandit King's ruined fort",
    court,
    y,
    [box3(-6, y, -125.6, 6, y + 3, -125), box3(-15, y + 3.2, -144, -14.4, y + 5.2, -136), box3(6, y + 3.2, -155, 10, y + 5.2, -154.4)],
    boss.id,
    undefined,
    [box3(-24, y - 1, -162, 18, y + 11, -118)],
    seal ? [seal] : [],
    { x: -6, z: -133 },
  );
}
