// THE SLOT GORGE's CRACKS, FILLED (the Mechanics Lead, 104005c5): behind the outer face of each of leg 4's two run-rocks the ground falls from the
// gorge's wall (88 m and more, 2 m out) to the passage's floor under the rock: a V one body wide, about 8 m deep, along the rock's whole
// length. Whoever stepped off the rock on that side hung in it until the game freed him. Plain rock fills it, FROM THE ROCK's FACE INTO
// THE HILL, LEVEL WITH THE ROCK's TOP: ended lower it would hold him between the rock and the slope once more. Its top sheds him (`slideTop`),
// back onto the rock: the gorge has no new place to stand. The rocks, their running faces and their tops are not touched.
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PalaceBuilder } from './kit';

export const GORGE_FILL = {
  tag: 'gorge-fill',
  /** from the rock's outer face into the hill (m): the slide-off fence's widest. The hill passes the rocks' top 1.4 to 1.6 m out */
  wide: 1.5,
  /** stretched z the east piece begins at: south of it is the bay's floor, with no hill behind the rock */
  eastFrom: 878,
};

/** leg 4's run-rocks, by their tag and place: [west, east] */
export function gorgeRocks(level: Level): [Solid, Solid] | null {
  const r = level.solids.filter((s) => s.tag === 'run-rock' && s.box.min.x > 45 && s.box.max.x < 65 && s.box.max.z > 860 && s.box.min.z < 920).sort((a, b) => a.box.min.x - b.box.min.x);
  return r.length === 2 ? [r[0], r[1]] : null;
}

/** Last of the palace's solids, so no built id moves. */
export function fillGorge(level: Level): Solid[] {
  const rocks = gorgeRocks(level);
  if (!rocks) return [];
  const b = new PalaceBuilder(level), G = GORGE_FILL;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const [W, E] = rocks.map((s) => s.box);
  const piece = (x0: number, x1: number, z0: number, q: typeof W) => b.solid(box3(r3(x0), q.min.y, z0, r3(x1), q.max.y, q.max.z), 'rock', G.tag, { slideTop: true });
  return [piece(W.min.x - G.wide, W.min.x, W.min.z, W), piece(E.max.x, E.max.x + G.wide, Math.max(E.min.z, G.eastFrom), E)];
}
