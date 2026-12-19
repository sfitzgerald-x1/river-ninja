// ARENA 3 (A3) — the journey coder (loan). Built from its frame (`ArenaFrame`, arenaKit.ts); step S keeps today's absolute
// coordinates (`todayOnly`), the parallel step makes them relative to `frame.stop`.

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { platform } from './kit';

import { bossSpawn, deck, DECK_H, DOOR_H, fortRecord, registerArena, softWall, todayOnly, type ArenaFrame, type ArenaInfo, type FortWithLeaves } from './arenaKit';

// ------------------------------------------------------------------------------------------------ A3
/** The Hollow Ronin's sunken shrine: a graveyard behind broken 3 m walls (S, W, E, with gaps), open north to the great
 *  stair, the ruined shrine's base, the collapsed hall's two wall stubs as a kick pair of decks, tombstones, a plinth. */
export function buildArena3(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  todayOnly(frame, 'A3');
  const S = frame.stop;
  const P = S.pad!;
  const y = S.y;
  const g = 103;
  const line: ArenaInfo['perimeter'] = [];
  const decks: number[] = [];
  const w = (r: { x0: number; z0: number; x1: number; z1: number }, h = 3) => softWall(b, r, y, h, 'stone', 'temple-wall', g, line);
  // broken walls: the entrance at x 39 … 43 (south, the shrine stairs' mouth); gaps where they have fallen; the north
  // is open to the great stair (its rim, the hard line, lies within 18 m there)
  w(rectXZ(P.x0, P.z0, 39, P.z0 + 0.6));
  w(rectXZ(43, P.z0, 54, P.z0 + 0.6));
  w(rectXZ(56.5, P.z0, P.x1, P.z0 + 0.6), 2.2);
  w(rectXZ(P.x0, P.z0 + 0.6, P.x0 + 0.6, 128));
  w(rectXZ(P.x0, 131, P.x0 + 0.6, 135), 2.4);
  w(rectXZ(P.x1 - 0.6, P.z0 + 0.6, P.x1, 126));
  w(rectXZ(P.x1 - 0.6, 129, P.x1, 136));
  // the ruined shrine's stone base: a 0.6 m PLINTH (cover in the Ronin's fight). It was tagged 'ronin-shrine', which the
  // renderer draws as a hall with its roof at the solid's top — a roof lying on the ground (the user: "a weird house that
  // is just a roof on the ground"); a plinth it is (the same box: the tuned fight floor does not change)
  b.grounded(rectXZ(31.5, 121, 38.5, 133), y + 0.6, 'stone', { tag: 'plinth', group: g });
  // the collapsed hall's standing wall stubs: two decks 4.2 m (2 m thick), faces 3 m apart — a kick pair
  deck(b, rectXZ(49, 128.6, 56, 130.6), y, 'stone', 'temple-wall', g, decks);
  deck(b, rectXZ(49, 133.6, 56, 135.6), y, 'stone', 'temple-wall', g, decks);
  // broken low walls and tombstones (0.6 m cover)
  for (const r of [rectXZ(40, 133, 43, 133.6), rectXZ(40, 124, 43, 124.6)]) b.grounded(r, y + 0.6, 'stone', { tag: 'temple-wall', group: g });
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 4; i++) {
      const cx = 47 + i * 3 + row * 1.5;
      const cz = 123 + row * 4;
      b.grounded(rectXZ(cx - 0.4, cz - 0.29, cx + 0.4, cz + 0.29), y + 0.6, 'stone', { tag: 'grave', group: g });
    }
  // the central plinth (deck 3 m)
  decks.push(platform(b, 43.8, 131, 1.2, 3, g).id);
  for (const [mx, mz] of [
    [38, 124],
    [54, 128],
    [44, 142],
    [58, 146],
  ])
    b.decorAt('mist', mx, mz, { scale: 0.35, tag: 'ronin' });
  for (const [lx, lz] of [
    [37.5, 119.5],
    [44.5, 119.5],
    [42, 140],
    [50, 140],
  ])
    b.decorAt('stoneLantern', lx, lz, { tag: 'ronin' });
  // (the south torii on the approach: build.ts `arenaApproach`)
  const gate = box3(39, y, P.z0, 43, y + DOOR_H, P.z0 + 0.6);
  const court = rectXZ(P.x0 + 2, P.z0 + 2, P.x1 - 2, 148.4);
  const boss = bossSpawn(b, 'hollowRonin', 3, 46, 138, Math.PI, y);
  const seal = frame.seal;
  registerArena({
    stop: 'A3',
    fortId: 3,
    boss: 'hollowRonin',
    floorY: y,
    clearRadius: 4,
    chargeLanes: [],
    kickPairs: [{ lane: { x0: 49, z0: 130.6, x1: 56, z1: 133.6 }, axis: 'x' }],
    entry: [41, P.z0],
    exit: [46, 149],
    seal,
    perimeter: line,
    decks,
    roofed: false,
  });
  return fortRecord(b, 3, "The Hollow Ronin's sunken shrine", court, y, [gate, box3(31, y, 148.4, 61, y + 3, 149)], boss.id, gate, [box3(30, y - 1, 117, 62, y + DECK_H + 1, 149)], seal ? [seal] : [], { x: 46.5, z: 144.5 });
}

