// THE GUARD TOWER BY THE RED GATES (leg 3's late structure; the user, 2026-12-23: "The shuriken is too hard to get up to ... maybe we have a small
// wooden guard tower with an archer that is close enough you can double jump to the top of the gates").
//
// Up from the waystation's square, past one archer, then a double jump of 5 m onto the last gate's top beam, 1.4 m higher: there the run on the gate
// tops begins (gateTops.ts). A miss drops him on the road, unhurt.
//
// It is a wooden lookout (woodenLookout.ts): the ladder on the square's side, the open side toward the gates. The fork's paved way (gatesFork.ts,
// `link`) comes into the road under its corner toward the gates; the deck's underside is 3.18 m up: he runs through beneath it, between the posts.
import type { Solid } from '../../core/contract';
import type { PostStretchJob } from '../ascent/journey';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';
import { woodenLookout } from './woodenLookout';

export const GATE_TOWER_ON = { on: true };

export const GATE_TOWER = { at: [47.0, 360.5], half: 1.4, deckH: 3.4, archer: { id: 2122, group: 241 } } as const;

const BUILD = {
  /** kept clear of trees and undergrowth: round the tower, and `lane` m to each side of the jump to the last gate's beam */
  clear: { round: 2.5, lane: 1.5, to: [42.9, 357.7] },
  /** she looks down at the red gates */
  yaw: -2.3,
} as const;
const BY = 'the guard tower by the red gates (leg 3)';

/** its deck, by its place: other lookouts carry the same tag */
export const isGateTowerDeck = ({ tag, box }: Solid): boolean => {
  const { at: [x, z] } = GATE_TOWER;
  return tag === 'lookout-deck' && x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z;
};

export function journeyGateTower(ctx: JourneyCtx): LegStructures {
  const { at: [cx, cz], half, deckH } = GATE_TOWER;
  const P = new Parts(ctx.terrain, 3, 0);
  woodenLookout(P, { at: GATE_TOWER.at, half, height: deckH, ladderSide: '+z', openSide: '-x', roof: true });

  const free = { trees: true, undergrowth: true, zones: false };
  const C = BUILD.clear;
  P.clear(cx - C.round, cz - C.round, cx + C.round, cz + C.round, free);
  const n = Math.ceil(Math.hypot(C.to[0] - cx, C.to[1] - cz));
  for (let i = 1; i <= n; i++) {
    const [x, z] = [cx + ((C.to[0] - cx) * i) / n, cz + ((C.to[1] - cz) * i) / n];
    P.clear(x - C.lane, z - C.lane, x + C.lane, z + C.lane, free);
  }
  return P.out;
}

/** HER ARCHER, alone in her group, on the finished deck. After the stretch, with an explicit id: no other enemy's number moves */
export const gateTowerArcherAfterStretch: PostStretchJob = (level, parts, stretch) => {
  const { at: [x, z], archer: { id, group } } = GATE_TOWER;
  const deck = level.solids.find(isGateTowerDeck);
  if (!deck) throw new Error('the guard tower by the red gates: its deck is not there');
  if (level.spawns.enemies.some((e) => e.id === id || e.groupId === group)) throw new Error(`the guard tower by the red gates: enemy ${id} or group ${group} is taken`);
  const pos = { x, y: deck.box.max.y + 0.02, z };
  level.spawns.enemies.push({ id, leg: 3, kind: 'ninja', class: 'archer', pos, yaw: BUILD.yaw, groupId: group });
  if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id, by: BY, added: true });
  // (the way up to her, in leg 3's own record: `journeyProblems` asks one for every archer on a perch)
  const foot = { x, y: deck.box.max.y - GATE_TOWER.deckH, z: z + GATE_TOWER.half + 1 };
  parts.legs.find((s) => s.leg === 3)?.routes.push({ kind: 'opener', start: foot, end: { ...pos }, moves: [{ move: 'mantle', at: { ...pos } }], par: 3 });
};
