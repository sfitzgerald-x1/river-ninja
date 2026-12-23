// THE KEEPERS' GATE (leg 3's; the user, 2026-12-22: "a progression gate in front of the parkour challenge ... that requires clearning
// the ronin on the left path AND a blue armored knight on the right path to open"). It bars the top switchback where both paths of the
// fork (gatesFork.ts) have met, before the slot gorge. Two steps: the frame and its wall are a late structure (`journeyKeepersGate`); the
// gate's record, its two keepers and the two ninjas who make room for them are a post-stretch job (`keepersGateAfterStretch`).
//
// The road runs through its middle, so he sees it from the front as he comes along. North, its post stands against the flank of the
// gorge's west rock; south, the bank down to the middle switchback is only 3.3 m high, so a rock wall runs along its edge and into the
// cliff: his two drops back to the knight lie before the gate. Nothing here can be climbed or rested on, and every top is at least 8.2 m
// over the road (the Mechanics Lead's wall rule; the highest foothold is measured on the built level, gatesForkGate.test.ts).
import type { BarredGate, EnemySpawn, Level } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { Parts } from './kit';
import { feet } from './leg2';
import type { JourneyCtx, LegStructures } from './types';

type XZ = readonly [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const KEEPERS_GATE_ON = { on: true };
const BY = "the keepers' gate (leg 3)";

export const KEEPERS_GATE = {
  id: 9,
  /** the gate's plane, its opening along z (the road's middle there: z 426.8), and how high the opening is */
  x: [18.2, 19.6] as const,
  opening: { z0: 424.7, z1: 428.9, high: 5 },
  /** the shut leaves: thinner than the frame, face to face with it at both sides and under the lintel; `sunk` m into the lowest ground under them */
  leaf: { x0: 18.7, x1: 19.1, sunk: 0.13 },
  /** the north post, against the gorge's west rock (its flank at x 18.3, from z 428); the south post; how high the frame stands over the road
   *  (10.4 m -> 61.4 m: at least 3.6 m over the 57.55 m kick off run-rock #1767 beside the north post — Movement Audit & the captain, 2026-12-23) */
  north: 430.1,
  south: 421.2,
  top: 10.4,
  /** the rock wall along the bank's edge: from the south post to the cliff, and its end built into it */
  wall: { z0: 421.2, z1: 422.4, x0: -0.6, end: { x1: 0.6, z1: 426 } },
  /** the ground both keepers stand on, for the line on the screen: the whole fork, from the split to this gate */
  court: { x0: 0, z0: 262, x1: 126, z1: 432, floor: 40.5 },
  tag: 'keepers-gate',
  /** THE TWO KEEPERS, a group each. The ids and groups are FIXED: a save names its dead by id. (Group 238 is the gates' entry's, farBank.ts;
   *  2109 and 235 stay reserved there) */
  keepers: {
    /** the right path: the blue knight in his clearing (`LEG3.knight`) */
    knight: { id: 2120, group: 239, class: 'heavy', at: [27, 311] },
    /** the left path: the ronin on the far bank's trail (`FAR_BANK.duel`) */
    ronin: { id: 2121, group: 240, class: 'wanderer', at: [90, 342] },
  },
  /** THE RONIN's GROUND (the captain): at least 16 m from every other post, 24 m from 2108, never into the river */
  roninGround: [{ x0: 84, x1: 96, z0: 336, z1: 354 }],
  /** WHO MAKES ROOM (the Mechanics Lead): the white ninja from the knight's clearing and the red from the ronin's way in, each at least 24 m from
   *  both keepers' grounds, on level ground (< 1°; x = 118 was on the 37°–40° valley wall). They keep their ids and groups */
  moved: [
    { id: 2100, at: [114, 422], faces: [104, 422] },
    { id: 2108, at: [86, 304], faces: [86, 312] },
  ],
  /** no trunk of the far bank's wood within this of a moved ninja's post (m, square) */
  room: 1.6,
} as const;

/** The frame, the wall, and the room at the two new posts */
export function journeyKeepersGate(ctx: JourneyCtx): LegStructures {
  const G = KEEPERS_GATE;
  const P = new Parts(ctx.terrain, 3, 0);
  const road = P.hf.height((G.x[0] + G.x[1]) / 2, (G.opening.z0 + G.opening.z1) / 2);
  const top = Math.round((road + G.top) * 100) / 100;
  /** a piece of the lock from under the ground (or `from`) to the frame's top: never climbed, never rested on */
  const piece = (x0: number, z0: number, x1: number, z1: number, material: 'rock' | 'stone', tag: string, key: string, from?: number) =>
    Object.assign(P.solid(box3(x0, from ?? P.range(x0, z0, x1, z1).min - 0.6, z0, x1, top, z1), material, { tag, key }), { climbable: false, slideTop: true });
  piece(G.x[0], G.opening.z1, G.x[1], G.north, 'stone', G.tag, 'keepers-north');
  piece(G.x[0], G.south, G.x[1], G.opening.z0, 'stone', G.tag, 'keepers-south');
  piece(G.x[0], G.opening.z0, G.x[1], G.opening.z1, 'stone', G.tag, 'keepers-lintel', road + G.opening.high);
  piece(G.wall.x0, G.wall.z0, G.x[0], G.wall.z1, 'rock', 'cliff', 'keepers-wall');
  piece(G.wall.x0, G.wall.z1, G.wall.end.x1, G.wall.end.z1, 'rock', 'cliff', 'keepers-wall-end');
  P.clear(G.wall.x0 - 1, G.wall.z0 - 1, G.x[1] + 2, G.north + 1, { trees: true, undergrowth: true, zones: false });
  for (const { at: [x, z] } of G.moved) P.clear(x - G.room, z - G.room, x + G.room, z + G.room, { trees: true, undergrowth: false, zones: false });
  return P.out;
}

/** The frame's lintel as built. Throws where there is none: a gate without its frame would stand open at the sides. */
export function keepersLintel(level: Level): Box3 {
  const frame = level.solids.filter((s) => s.tag === KEEPERS_GATE.tag);
  if (!frame.length) throw new Error(`${BY}: no frame on this level`);
  return frame.reduce((m, s) => (s.box.min.y > m.box.min.y ? s : m)).box;
}

/** THE STEP: the gate's record, its two keepers, the two who make room. Everything it adds is made new for this level */
export const keepersGateAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  const G = KEEPERS_GATE;
  const enemies = level.spawns.enemies;
  // (nobody spawns past an arena that is not built: without the road's own enemies there are no keepers, and the frame stands open)
  if (!enemies.some((e) => e.id === G.moved[0].id)) return;
  const hf = new Heightfield(level.terrain);
  const on = ([x, z]: XZ) => feet((a, b) => hf.height(a, b), x, z);

  // (2108 is the far bank's: not there when that is switched off)
  for (const { id, at, faces } of G.moved) {
    const e = enemies.find((q) => q.id === id);
    if (!e) continue;
    e.pos = on(at);
    e.yaw = yawOf({ x: faces[0] - at[0], y: 0, z: faces[1] - at[1] });
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id, by: BY });
  }

  // both look south, to the split he comes from
  for (const k of [G.keepers.knight, G.keepers.ronin]) {
    const spawn: EnemySpawn = { id: k.id, leg: 3, kind: 'ninja', class: k.class, groupId: k.group, pos: on(k.at), yaw: Math.PI };
    if (k.class === 'wanderer') spawn.ground = G.roninGround.map((b) => box3(b.x0, spawn.pos.y - 4, b.z0, b.x1, spawn.pos.y + 6, b.z1)); // (y is ignored by the rule)
    enemies.push(spawn);
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id: k.id, by: BY, added: true });
  }

  // the two leaves are ONE bar: a seam between two would meet nothing (`gateJoints.ts`)
  const lintel = keepersLintel(level);
  let low = Infinity;
  for (let z: number = G.opening.z0; z <= G.opening.z1 + 1e-9; z += 0.3) for (const x of [G.leaf.x0, G.leaf.x1]) low = Math.min(low, hf.height(x, z));
  const gate: BarredGate = {
    id: G.id,
    bar: [box3(G.leaf.x0, Math.round((low - G.leaf.sunk) * 1000) / 1000, G.opening.z0, G.leaf.x1, lintel.min.y, G.opening.z1)],
    // (its floor band: from the lowest ground a keeper stands on to the road before the gate)
    court: box3(G.court.x0, G.court.floor, G.court.z0, G.court.x1, lintel.min.y - G.opening.high + 3, G.court.z1),
    groups: [G.keepers.knight.group, G.keepers.ronin.group],
    keepers: true,
    look: 'doors',
  };
  (level.barredGates ??= []).push(gate);
};
