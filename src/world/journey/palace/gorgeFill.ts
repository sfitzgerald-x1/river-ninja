// THE SLOT GORGE's CRACKS, FILLED (the Mechanics Lead, 104005c5): behind the outer face of each of leg 4's two run-rocks the ground falls from the
// gorge's wall (88 m and more, 2 m out) to the passage's floor under the rock: a V one body wide, about 8 m deep, along the rock's whole
// length. Whoever stepped off the rock on that side hung in it until the game freed him. Plain rock fills it, FROM THE ROCK's FACE INTO
// THE HILL, AND HIGHER THAN THE ROCK's TOP BY MORE THAN HE STEPS UP: its face stops him there like a wall. (Level with it, whoever held forward towards the
// hill was let on to it, shed, and let on to it again, shaking on the spot for as long as he held it: the Movement Audit, 67 of 504 runs. Ended lower it
// would hold him between the rock and the slope once more.) Its top sheds him (`slideTop`), back onto the rock: the gorge has no new place to stand. The
// rocks, their running faces and their tops are not touched.
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PalaceBuilder } from './kit';

export const GORGE_FILL = {
  tag: 'gorge-fill',
  /** from the rock's outer face into the hill (m): the slide-off fence's widest. The hill passes the rocks' top 1.4 to 1.6 m out */
  wide: 1.5,
  /** how far its top stands over the rock's (m): a step up is 0.4 */
  up: 0.6,
  /** stretched z the east piece begins at: south of it is the bay's floor, with no hill behind the rock */
  eastFrom: 878,
  /** the east piece's north end: there the gorge's wall falls to the court while the mountain's cliff behind it stands on (from 78 at x 60 to 111 at
   *  x 62), and between the piece and the cliff a slot one body wide held him (the combat coder: 3 of 18,172 falls, at (60.05, 84.2, 916.3)).
   *  A corner stone closes it: so far into the cliff (it passes the rocks' top at x 60.52), and over the last `long` m */
  corner: { wide: 1.2, long: 3 },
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
  const piece = (x0: number, x1: number, z0: number, q: typeof W) => b.solid(box3(r3(x0), q.min.y, z0, r3(x1), r3(q.max.y + G.up), q.max.z), 'rock', G.tag, { slideTop: true });
  return [piece(W.min.x - G.wide, W.min.x, W.min.z, W), piece(E.max.x, E.max.x + G.wide, Math.max(E.min.z, G.eastFrom), E)];
}

/** The corner stone at the east piece's north end (`GORGE_FILL.corner`). Added after the push that has the fill: after the outer wall's coping, the
 *  very last of the palace's solids, so that no id of that build moves. */
export function closeGorgeCorner(level: Level): Solid | null {
  const rocks = gorgeRocks(level);
  if (!rocks) return null;
  const G = GORGE_FILL, E = rocks[1].box, r3 = (v: number) => Math.round(v * 1000) / 1000, x0 = r3(E.max.x + G.wide);
  return new PalaceBuilder(level).solid(box3(x0, E.min.y, r3(E.max.z - G.corner.long), r3(x0 + G.corner.wide), r3(E.max.y + G.up), E.max.z), 'rock', G.tag, { slideTop: true });
}
