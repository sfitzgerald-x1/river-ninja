// THE GAME's FIRST BRIDGE (the user: "can we make it a bit nicer? I like the style of the one crossing the river in the summer maze with the
// lanterns"): railings on the old side boards and four lantern posts, on the flat bridge of `riverCrossings()` (ascent/build.ts). The warm planks, the bow
// of the handrail and the lanterns are its drawing (render/world/firstBridge.ts).
// THE DECK STAYS THE ONE FLAT PIECE IT WAS. An arch of 24 solid planks stopped a jumping man dead at a plank's front, 1 to 4 cm high, for in the air he steps
// up nothing: 85 of 681 jumps at a run, 77 of 681 at a sprint; on the flat deck none of 3632.
// Only added: the deck, its side boards and its piers keep their place, size and id. The one change to an old piece: the side boards' tops shed
// him, as the railings over them do. A post-stretch job; its ids lie below zero, so no built id moves.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

export const FIRST_BRIDGE_ON = { on: true };
export const FIRST_BRIDGE = {
  /** the river crossings' group in ascent/build.ts: how the old pieces are found, and the new ones' too (one bridge for every check) */
  group: 1320,
  railTag: 'first-bridge-rail',
  postTag: 'first-bridge-post',
  /** the first new id; the others follow downward (-2000 and -2100 belong to other builders) */
  id: -2200,
  /** m: how far a railing goes into the board it lies on. NONE: it is exactly as wide, so with any depth at all its sides would lie in the same planes
   *  as the board's (`coplanarFaces`). Resting on it, only hidden faces touch */
  bite: 0,
  /** pieces of railing a side, all equally high (the drawing counts them) */
  rails: 4,
  /** m of the old board left bare at its south and north end, where the board alone does, almost as high. The hidden blades wade past right beside it
   *  and climb out in the north: at a railing on these places they jumped up its side and slid off again, over and over (2301, 31 runs to the road
   *  beyond: 5.4 s over the old bridge, 6.5 with a railing from 2.1 m on, 3.35 from 4.3 m on) */
  bare: { south: 4.27, north: 2.13 },
  /** m over the deck: the old boards' height over the way */
  railHeight: 0.9,
  /** m: at least this far over the board, so that its top is covered wherever a railing stands */
  railLeast: 0.02,
  /** m: a lantern post's length along the way (across it, it is as wide as the board, 0.3 m) */
  post: 0.3,
  /** m over the deck's top: a lantern at head height, over the railing's end */
  postHeight: 1.5,
  /** m under the lowest ground or deck beside it, so that no foot shows */
  postSink: 0.3,
};
export interface FirstBridge {
  /** the old pieces' ids */
  deck: number;
  boards: number[];
  /** the new ones, in the order of their ids; railings from south to north, the west side first */
  ids: number[];
  rails: Box3[];
  posts: Box3[];
}
/** what was laid */
export const FIRST_BRIDGE_OF = new WeakMap<Level, FirstBridge>();

const BY = 'the first bridge';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** the old bridge: its deck, its two side boards (west first) and its piers */
export function firstBridgeParts(level: Level): { deck: Solid; boards: Solid[]; piers: Solid[] } {
  const of = (tag: string) => level.solids.filter((s) => s.group === FIRST_BRIDGE.group && s.tag === tag);
  const [decks, boards, piers] = [of('bridge'), of('beam'), of('pillar')];
  if (decks.length !== 1 || boards.length !== 2) throw new Error(`${BY}: ${decks.length} decks and ${boards.length} side boards in group ${FIRST_BRIDGE.group}, not 1 and 2`);
  return { deck: decks[0], boards: boards.sort((a, b) => a.box.min.x - b.box.min.x), piers };
}

function railsOn(board: Box3, deck: Box3): Box3[] {
  const C = FIRST_BRIDGE;
  const [from, to] = [board.min.z + C.bare.south, board.max.z - C.bare.north];
  const at = (i: number) => r3(from + ((to - from) * i) / C.rails);
  const top = r3(Math.max(deck.max.y + C.railHeight, board.max.y + C.railLeast));
  return Array.from({ length: C.rails }, (_, i) => box3(board.min.x, r3(board.max.y - C.bite), at(i), board.max.x, top, at(i + 1)));
}

function postsAt(level: Level, board: Box3, deck: Box3): Box3[] {
  const C = FIRST_BRIDGE;
  const hf = new Heightfield(level.terrain);
  return [r3(board.min.z - C.post), board.max.z].map((z0) => {
    const z1 = r3(z0 + C.post);
    // (0.3 m on a grid of metres: the ground's lowest point under it is at a corner, or as good as)
    const ground = Math.min(...[board.min.x, board.max.x].flatMap((x) => [hf.height(x, z0), hf.height(x, z1)]));
    return box3(board.min.x, r3(Math.min(ground, deck.min.y) - C.postSink), z0, board.max.x, r3(deck.max.y + C.postHeight), z1);
  });
}

export const firstBridgeAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch, as the pond crossing does: the game always builds with it)
  if (!FIRST_BRIDGE_ON.on || !stretch) return;
  const C = FIRST_BRIDGE;
  const { deck, boards } = firstBridgeParts(level);
  const rails = boards.flatMap((b) => railsOn(b.box, deck.box));
  const posts = boards.flatMap((b) => postsAt(level, b.box, deck.box));

  const taken = new Set(level.solids.map((s) => s.id));
  let id = C.id;
  const piece = (box: Box3, tag: string): Solid => {
    if (taken.has(id)) throw new Error(`${BY}: id ${id} is taken`);
    return { box, material: 'wood', tag, group: C.group, id: id--, leg: 1, slideTop: true, climbable: false };
  };
  const made = [...rails, ...posts].map((b, i) => piece(b, i < rails.length ? C.railTag : C.postTag));
  for (const b of boards) b.slideTop = true;
  // (behind its own group, not at the end: the palace's last piece must stay the level's last solid)
  let last = level.solids.length - 1;
  while (level.solids[last].group !== C.group) last--;
  level.solids.splice(last + 1, 0, ...made);
  // (at the FRONT of the record: the pond crossing's test holds that its slabs are the last entries)
  (stretch.replaced ??= []).unshift(
    ...boards.map((b) => ({ kind: 'solid' as const, id: b.id, by: BY })),
    ...made.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })),
  );
  FIRST_BRIDGE_OF.set(level, { deck: deck.id, boards: boards.map((b) => b.id), ids: made.map((s) => s.id), rails, posts });
};
