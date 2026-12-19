// ARENA 2 (A2) — the Dragon Empress's lantern court (the combat coder, on loan for the journey). Built from its frame
// (`ArenaFrame`, arenaKit.ts): every point is RELATIVE TO HER PAD (`frame.stop.pad`, floor `frame.stop.y`) — today's
// layout gives today's level exactly (identity.test.ts); a layout that moves her court moves all of it with the pad.
// What stands round it is not hers: the south torii (build.ts `arenaApproach`), the channel (relief: `channelOf(stop)`),
// her guards' posts (build.ts, offset by the frame), the seal (`frame.seal`, absolute).

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';
import { channelOf } from './relief';
import { bossSpawn, deck, DECK_H, DOOR_H, fortRecord, registerArena, softWall, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';

/** Her court's points as offsets from the pad's (x0, z0) corner (today: the pad is x −37 … −3, z 0 … 30). */
export const A2 = {
  /** The south entrance gap (and its gate), x offsets. */
  gate: { u0: 5, u1: 9 },
  /** The east wall runs from the south wall to this z offset; north of it the east side is open (the channel's way out). */
  eastWallTo: 18,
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
} as const;

export function buildArena2(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const X = (u: number) => P.x0 + u;
  const Z = (v: number) => P.z0 + v;
  const R = (r: { u0: number; v0: number; u1: number; v1: number }) => rectXZ(X(r.u0), Z(r.v0), X(r.u1), Z(r.v1));
  const g = 102;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  // court walls 3 m (the thousand gates' rim stands 11 m over the court: a 3 m wall top keeps it out of reach)
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => softWall(b, r, y, 3, 'stone', 'temple-wall', g, line);
  // court walls: the entrance gap (south)
  w(rectXZ(P.x0, P.z0, X(A2.gate.u0), P.z0 + 0.5));
  w(rectXZ(X(A2.gate.u1), P.z0, P.x1, P.z0 + 0.5));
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
  decks.push(platform(b, (ch.x0 + ch.x1) / 2, ch.z - 0.75, 1.2, 3, g).id);
  for (const [lu, lv] of A2.lanterns) b.decorAt('stoneLantern', X(lu), Z(lv), {});
  for (const [bu, bv] of A2.banners) b.decorAt('banner', X(bu), Z(bv), { tag: 'dragon' });
  // (the south torii on the approach: build.ts `arenaApproach`)
  const gate = box3(X(A2.gate.u0), y, P.z0, X(A2.gate.u1), y + DOOR_H, P.z0 + 0.5);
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
    entry: [X((A2.gate.u0 + A2.gate.u1) / 2), P.z0],
    exit: [X(A2.exit.u), Z(A2.exit.v)],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  const north = box3(X(A2.north.u0), y, Z(A2.north.v0), X(A2.north.u1), y + A2.north.h, Z(A2.north.v1));
  const extra = box3(X(A2.extra.u0), y - 1, Z(A2.extra.v0), X(A2.extra.u1), y + DECK_H + 1, Z(A2.extra.v1));
  return fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [gate, north], boss.id, gate, [extra], seal ? [seal] : [], { x: X(A2.bell.u), z: Z(A2.bell.v) });
}
