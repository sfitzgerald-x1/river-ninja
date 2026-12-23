// THE LANTERN POSTS OF THE BAMBOO VALLEY's TWO PLANK BRIDGES (the user, of the picture with dark red bridges and four lantern posts each:
// "Yes, build it like this"): the solids only; the posts, their lanterns and the red planks are drawn by the artist, from these records.
// They stand OUTSIDE the deck's edges, 6 cm clear of them: the decks are fought on and sprinted over, so their full width stays free.
// Nobody can stand on one or hold on to it (`Solid.slideTop`). Only added: nothing else moves or goes.
// Their ids are their own, below 0, and they lie beside their deck in the list, not at its end: a number after the last would shift with every
// palace piece, and the palace's coping must stay the level's last solid (as for the pond's slabs, ./pondCrossing.ts).
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import type { PostStretchJob } from '../ascent/journey';
import { FOREST_BRIDGES_OF } from '../forestBridges';

export const BRIDGE_POSTS_ON = { on: true };
export const BRIDGE_POSTS = {
  /** the first post's id; the others count down from it, to -2327 (-2300 … -2307 are the pond's slabs) */
  firstId: -2320,
  /** their own tag, so that no rule for decks, beams or trunks takes them for one */
  tag: 'forest-bridge-post',
  /** m: its size along the deck and across it */
  along: 0.52,
  across: 0.36,
  /** m: its top over the deck's top, and its foot under the deck's top (the brook's east bank falls 0.65 m beside the deck on seed 7, 0.46 to 0.54 on the others) */
  top: 1.3,
  foot: 0.9,
  /** m: its centre, from the deck's end inward: on the dry part of the bank */
  inFromEnd: 0.32,
  /** m: its centre, outside the deck's edge */
  outFromEdge: 0.24,
  /** m: the lowest ground under it stands at least this far over its bottom, so no foot ever hangs free */
  bury: 0.1,
};
/** what was set: for each deck (its solid's id) its posts' ids and boxes */
export const BRIDGE_POSTS_OF = new WeakMap<Level, { deck: number; ids: number[]; boxes: Box3[] }[]>();

const BY = 'the bridge posts';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** the four posts of a deck; u runs along it (its longer side), v across */
function postBoxes({ min, max }: Box3): Box3[] {
  const C = BRIDGE_POSTS;
  const alongX = max.x - min.x >= max.z - min.z;
  const [u0, u1, v0, v1] = alongX ? [min.x, max.x, min.z, max.z] : [min.z, max.z, min.x, max.x];
  const [y0, y1] = [r3(max.y - C.foot), r3(max.y + C.top)];
  return [u0 + C.inFromEnd, u1 - C.inFromEnd].flatMap((u) => [v0 - C.outFromEdge, v1 + C.outFromEdge].map((v) => {
    const [a0, a1, b0, b1] = [u - C.along / 2, u + C.along / 2, v - C.across / 2, v + C.across / 2].map(r3);
    return alongX ? box3(a0, y0, b0, a1, y1, b1) : box3(b0, y0, a0, b1, y1, a1);
  }));
}

export const bridgePostsAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  const bridges = FOREST_BRIDGES_OF.get(level);
  if (!BRIDGE_POSTS_ON.on || !stretch || !bridges) return;
  const ph = new PhysicsWorld({ ...level, solids: [], zones: [] }); // (asked for the ground and the water only)
  const taken = new Set(level.solids.map((s) => s.id));
  let id = BRIDGE_POSTS.firstId;
  const built = bridges.map((b) => {
    const at = level.solids.findIndex((s) => s.id === b.solid);
    if (at < 0) throw new Error(`bridge posts: ${b.id}'s deck, solid ${b.solid}, is not in the level`);
    const deck = level.solids[at];
    const posts = postBoxes(deck.box).map((box): Solid => ({ id: id--, leg: 4, box, material: 'wood', tag: BRIDGE_POSTS.tag, group: deck.group, slideTop: true }));
    for (const { id: own, box: { min, max } } of posts) {
      if (taken.has(own)) throw new Error(`bridge posts: solid id ${own} is taken`);
      for (const x of [min.x, max.x]) for (const z of [min.z, max.z]) if (ph.waterAt(x, z)) throw new Error(`bridge posts: ${b.id}: water under post ${own} at (${x}, ${z})`);
      let low = Infinity;
      for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) low = Math.min(low, ph.terrainHeight(min.x + ((max.x - min.x) * i) / 4, min.z + ((max.z - min.z) * k) / 4));
      if (low < min.y + BRIDGE_POSTS.bury) throw new Error(`bridge posts: ${b.id}: post ${own}'s foot, y ${min.y}, is not ${BRIDGE_POSTS.bury} m in the ground (lowest ${low.toFixed(3)})`);
      (stretch.replaced ??= []).push({ kind: 'solid', id: own, by: BY, added: true });
    }
    level.solids.splice(at + 1, 0, ...posts);
    return { deck: deck.id, ids: posts.map((s) => s.id), boxes: posts.map((s) => s.box) };
  });
  BRIDGE_POSTS_OF.set(level, built);
};
