// ARENA 2 (A2) — the world coder. Built from its frame (`ArenaFrame`, arenaKit.ts); step S keeps today's absolute
// coordinates (`todayOnly`), the parallel step makes them relative to `frame.stop`.

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';
import { CHANNEL } from './relief';
import { bossSpawn, deck, DECK_H, DOOR_H, fortRecord, registerArena, softWall, todayOnly, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';


export function buildArena2(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  todayOnly(frame, 'A2');
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const g = 102;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  // court walls 3 m (the thousand gates' rim stands 11 m over the court: a 3 m wall top keeps it out of reach)
  const w = (r: { x0: number; z0: number; x1: number; z1: number }) => softWall(b, r, y, 3, 'stone', 'temple-wall', g, line);
  // court walls: the entrance gap at x −32 … −28 (south)
  w(rectXZ(P.x0, P.z0, -32, P.z0 + 0.5));
  w(rectXZ(-28, P.z0, P.x1, P.z0 + 0.5));
  w(rectXZ(P.x0, P.z0 + 0.5, P.x0 + 0.5, P.z1));
  w(rectXZ(P.x1 - 0.5, P.z0 + 0.5, P.x1, 18));
  // the vermilion pavilion closes the north-west: its body runs 12.6 m up (the drawn roof sits on it; nothing reaches it)
  // the pavilion: 15.1 m — a CAP nothing stands on or grabs (the last containment review's tightest line: 0.26 m on seed 3
  // by the air arc, 1.79 m by the lip rule from the plinth decks 19.5 m off; now ≥ 4.29 m by the lip rule)
  b.grounded(rectXZ(-37, 30, -15, 41.5), y + 15.1, 'wood', { tag: 'crimson-pavilion', group: g });
  // two kick pairs of lantern plinths (stone decks 4.2 m, 2.5 × 3.5 m tops, 3 m apart)
  deck(b, rectXZ(-35.5, 8, -33, 11.5), y, 'stone', 'plinth', g, decks);
  deck(b, rectXZ(-30, 8, -27.5, 11.5), y, 'stone', 'plinth', g, decks);
  // (faces 4 m long: a wall kick needs MOTOR_REACH.wallRun.minWallLength 3.73 m)
  deck(b, rectXZ(-14.5, 4.75, -12, 8.75), y, 'stone', 'plinth', g, decks);
  deck(b, rectXZ(-9, 4.75, -6.5, 8.75), y, 'stone', 'plinth', g, decks);
  // the lantern dais over the channel (the central zone; deck 3 m on four posts)
  decks.push(platform(b, -20, 15, 1.2, 3, g).id);
  for (const [lx, lz] of [
    [-25, 11],
    [-15, 11],
    [-25, 22],
    [-15, 22],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  for (const [bx, bz] of [
    [-35, 28],
    [-5, 26],
  ])
    b.decorAt('banner', bx, bz, { tag: 'dragon' });
  // (the south torii on the approach: build.ts `arenaApproach`)
  const gate = box3(-32, y, P.z0, -28, y + DOOR_H, P.z0 + 0.5);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, P.z1);
  const boss = bossSpawn(b, 'dragonEmpress', 2, -20, 22, Math.PI, y);
  const seal = frame.seal;
  registerArena({
    stop: 'A2',
    fortId: 2,
    boss: 'dragonEmpress',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: [
      { lane: { x0: -33, z0: 8, x1: -30, z1: 11.5 }, axis: 'z' },
      { lane: { x0: -12, z0: 5, x1: -9, z1: 8.5 }, axis: 'z' },
    ],
    entry: [-30, P.z0],
    exit: [-11, 30.3],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  void CHANNEL;
  return fortRecord(b, 2, "The Dragon Empress's lantern court", court, y, [gate, box3(-15, y, 29.5, -3, y + 3, 30.5)], boss.id, gate, [box3(-37, y - 1, 0, -3, y + DECK_H + 1, 30)], seal ? [seal] : [], { x: -11.5, z: 26.6 });
}

