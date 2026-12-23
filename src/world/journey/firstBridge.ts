// THE GAME's FIRST BRIDGE (the user: "can we make it a bit nicer? I like the style of the one crossing the river in the summer maze with the
// lanterns"). Its warm planks, its bowed handrail and side beams and the lanterns are a DRAWING (render/world/firstBridge.ts) on the flat bridge of
// `riverCrossings()` (ascent/build.ts), whose deck, side boards and piers stay solid exactly as they were. Only four lantern posts are new to touch.
// WHAT WAS TRIED AND TAKEN OUT, for whoever thinks of it again:
//  - an arch of 24 solid planks: in the air a man steps up nothing, so a plank's front, 1 to 4 cm high, stopped him dead (85 of 681 jumps at a run,
//    77 of 681 at a sprint; none of 3632 on the flat deck);
//  - solid railings on the side boards, and boards that shed him: the two hidden blades could no longer climb over and hung about on the bank (against a
//    man on the deck 80 attacks in 250 s, 134 on the old bridge, and once none for 11 s).
// A post-stretch job; its ids lie below zero, so no built id moves.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

export const FIRST_BRIDGE_ON = { on: true };
export const FIRST_BRIDGE = {
  /** the river crossings' group in ascent/build.ts: how the old pieces are found, and the new ones' too (one bridge for every check) */
  group: 1320,
  postTag: 'first-bridge-post',
  /** the first new id; the others follow downward (-2000 and -2100 belong to other builders) */
  id: -2200,
  /** m: a lantern post's length along the way (across it, it is as wide as the board, 0.3 m) */
  post: 0.3,
  /** m a post stands further out than its board, beside the board's end and not before it. So nobody touches one while any part of him is over the bridge,
   *  and he passes between the two (0.8 m). Measured in 3528 jumps at 5 to 20 degrees: up to 0.8 m out the posts stopped men the old bridge lets through,
   *  and before the board's end a post and the board made a corner; at exactly 1 m the gap is as wide as he is */
  postOut: 1.1,
  /** m over the deck's top: a lantern at head height, beside the railing's end */
  postHeight: 1.5,
  /** m under the lowest ground or deck beside it, so that no foot shows */
  postSink: 0.3,
};
export interface FirstBridge {
  /** the old pieces' ids */
  deck: number;
  boards: number[];
  /** the new ones, in the order of their ids: the west side first, each from south to north */
  ids: number[];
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

function postsAt(level: Level, board: Box3, deck: Box3): Box3[] {
  const C = FIRST_BRIDGE;
  const hf = new Heightfield(level.terrain);
  const out = Math.sign(board.min.x + board.max.x - deck.min.x - deck.max.x) * C.postOut, [x0, x1] = [r3(board.min.x + out), r3(board.max.x + out)];
  return [board.min.z, r3(board.max.z - C.post)].map((z0) => {
    const z1 = r3(z0 + C.post);
    // (0.3 m on a grid of metres: the ground's lowest point under it is at a corner, or as good as)
    const ground = Math.min(...[x0, x1].flatMap((x) => [hf.height(x, z0), hf.height(x, z1)]));
    return box3(x0, r3(Math.min(ground, deck.min.y) - C.postSink), z0, x1, r3(deck.max.y + C.postHeight), z1);
  });
}

export const firstBridgeAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch, as the pond crossing does: the game always builds with it)
  if (!FIRST_BRIDGE_ON.on || !stretch) return;
  const C = FIRST_BRIDGE;
  const { deck, boards } = firstBridgeParts(level);
  const posts = boards.flatMap((b) => postsAt(level, b.box, deck.box));

  const taken = new Set(level.solids.map((s) => s.id));
  let id = C.id;
  const piece = (box: Box3): Solid => {
    if (taken.has(id)) throw new Error(`${BY}: id ${id} is taken`);
    return { box, material: 'wood', tag: C.postTag, group: C.group, id: id--, leg: 1, slideTop: true, climbable: false };
  };
  const made = posts.map(piece);
  // (behind its own group, not at the end: the palace's last piece must stay the level's last solid)
  let last = level.solids.length - 1;
  while (level.solids[last].group !== C.group) last--;
  level.solids.splice(last + 1, 0, ...made);
  // (at the FRONT of the record: the pond crossing's test holds that its slabs are the last entries)
  (stretch.replaced ??= []).unshift(...made.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })));
  FIRST_BRIDGE_OF.set(level, { deck: deck.id, boards: boards.map((b) => b.id), ids: made.map((s) => s.id), posts });
};
