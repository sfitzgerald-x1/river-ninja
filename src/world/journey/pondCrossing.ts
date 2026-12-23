// THE POND's STONE BRIDGE (the user: "connect this stone bridge and make it more natural to walk, like other examples up valley, with a
// step on the other side so you can run across without having to jump"): slabs laid over the four stepping stones between the island and
// the forest gate, from the island's bank to the stone landing. Only added: the stones and the landing (`pondCrossing()` in
// ascent/build.ts) keep their place, size and id. A post-stretch job, the last of all, so no built id moves.
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';

export const POND_CROSSING_ON = { on: true };
export const POND_CROSSING = {
  /** the first slab's id; the others count down from it (-2000 … -2299 belong to other pieces) */
  firstId: -2300,
  /** the stones' and the landing's group in ascent/build.ts: how they are found */
  group: 2003,
  /** the slabs' own tag, so that no rule for stepping stones or stairs takes them for one */
  tag: 'pond-slab',
  /** m: room to run at an angle; the landing, 5.2 m wide, still stands out on both sides */
  width: 3,
  /** where the first slab begins: the island's ground still stands over its top there, so no edge shows */
  z0: -31.3,
  /** south to north: over the water a little uneven, as laid by hand (2 cm at most); the last three rise to the landing (21.0) in
   *  steps of 0.11 m at most, which he runs up without noticing */
  tops: [20.62, 20.61, 20.63, 20.62, 20.64, 20.72, 20.82, 20.91],
  /** how many at the north end rise, and stand on the bed as steps do: a floating step would leave a slot beside the last stone */
  rising: 3,
  /** m: a slab's thickness */
  thick: 0.3,
  /** m: at least this far into the stone it rests on, so that no two faces share a plane */
  bite: 0.02,
  /** m: the first slab and the rising ones go this far under the lowest ground of the crossing, so no foot ever shows */
  sink: 0.4,
  /** m: a gap under the slabs this high is refused: a crouching body is 1.05 m tall (`CROUCH_HEIGHT`) and must never fit */
  maxGap: 0.95,
  /** m between the ground's samples (its cells are 2 m) */
  sample: 0.1,
};
/** what was laid: the slabs' ids and boxes, south to north, and the highest gap under them */
export const POND_CROSSING_OF = new WeakMap<Level, { ids: number[]; boxes: Box3[]; gap: number }>();

const BY = 'the pond crossing';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** the stones, south to north, and the landing behind them */
export function pondStones(level: Level): { stones: Solid[]; landing: Solid } {
  const of = (tag: string) => level.solids.filter((s) => s.group === POND_CROSSING.group && s.tag === tag);
  const stones = of('stepping-stone').sort((a, b) => a.box.min.z - b.box.min.z);
  const landings = of('temple-step');
  if (stones.length !== 4 || landings.length !== 1) throw new Error(`pond crossing: ${stones.length} stepping stones and ${landings.length} landings in group ${POND_CROSSING.group}, not 4 and 1`);
  return { stones, landing: landings[0] };
}

function slabs(level: Level): { boxes: Box3[]; gap: number } {
  const C = POND_CROSSING;
  const { stones, landing } = pondStones(level);
  const mid = (s: Solid, k: 'x' | 'z') => (s.box.min[k] + s.box.max[k]) / 2;
  const x = stones.reduce((sum, s) => sum + mid(s, 'x'), 0) / stones.length;
  const [x0, x1] = [r3(x - C.width / 2), r3(x + C.width / 2)];
  // (every joint on the middle of a stone or halfway between two)
  const zs = stones.map((s) => mid(s, 'z'));
  const joints = zs.flatMap((z, i) => (i ? [(zs[i - 1] + z) / 2, z] : [z])).map(r3);
  const edges = [C.z0, ...joints, landing.box.min.z];
  if (edges.length !== C.tops.length + 1 || edges.some((z, i) => i > 0 && z <= edges[i - 1])) throw new Error(`pond crossing: the joints ${edges.join(', ')} do not fit ${C.tops.length} slabs`);

  const hf = new Heightfield(level.terrain);
  const lowest = (z0: number, z1: number) => {
    const [n, m] = [Math.ceil((x1 - x0) / C.sample), Math.ceil((z1 - z0) / C.sample)];
    let low = Infinity;
    for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) low = Math.min(low, hf.height(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * k) / m));
    return low;
  };
  const foot = r3(lowest(edges[0], edges[edges.length - 1]) - C.sink);
  const stoneTop = Math.min(...stones.map((s) => s.box.max.y));
  let gap = 0;
  const boxes = C.tops.map((top, i) => {
    const [a, b] = [edges[i], edges[i + 1]];
    const grounded = i === 0 || i >= C.tops.length - C.rising;
    const bottom = grounded ? foot : r3(Math.min(top - C.thick, stoneTop - C.bite));
    if (!grounded) gap = Math.max(gap, bottom - lowest(a, b));
    return box3(x0, bottom, a, x1, top, b);
  });
  if (gap >= C.maxGap) throw new Error(`pond crossing: ${gap.toFixed(2)} m between the bed and the slabs: a crouching body could get under them (under ${C.maxGap} m)`);
  return { boxes, gap };
}

export const pondCrossingAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch, as the palace does: the game always builds with it, and that level is the one the recorded checksums are of)
  if (!POND_CROSSING_ON.on || !stretch) return;
  const { boxes, gap } = slabs(level);
  // (NOT AT THE END OF THE LIST, AND NO NUMBER AFTER THE LAST: ids of their own below 0, beside the stones they lie on. The palace's coping must be the
  // level's last solid (`palace/lowWall.test.ts`), and builds that differ by a palace piece give everything after it other ids)
  let id = POND_CROSSING.firstId;
  const taken = new Set(level.solids.map((s) => s.id));
  const laid: Solid[] = boxes.map((box) => ({ box, material: 'stone', tag: POND_CROSSING.tag, id: id--, leg: 2 }));
  for (const s of laid) {
    if (taken.has(s.id)) throw new Error(`pond crossing: solid id ${s.id} is taken`);
    (stretch.replaced ??= []).push({ kind: 'solid', id: s.id, by: BY, added: true });
  }
  level.solids.splice(level.solids.indexOf(pondStones(level).landing) + 1, 0, ...laid);
  const ids = laid.map((s) => s.id);
  POND_CROSSING_OF.set(level, { ids, boxes, gap });
};
