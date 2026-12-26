// THE CRAG BY THE WATCH AS A ROCKY HILL (the user, of the block behind the plateau: "it should be more of a proper steep hill shape"): steep under
// its summit, running out along its ridge and down its sides, instead of a wall with a level top. DRAWN ONLY, on ground nobody comes to (y 66 and
// up): over its walls the hill only takes away, on its back it rises to the summit. The pines up there are drawn where the hill is
// (`onHill`): the level's own trees, trunks and numbers stay as they are.
import type { Decor, Level, Solid } from '../../core/contract';
import { smoothstep } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { BROKEN_ROCK_ON } from './brokenRock';

interface Peak { z: number; top: number; south: number; north: number }
export const CRAG_HILL = {
  x: 69.8, x0: 62, x1: 78, z0: 476, z1: 538, from: 66, foot: 64, wide: 4.5,
  /** the ridge's height far south and north of its two summits */
  ends: { south: 77, north: 88 },
  peaks: [{ z: 496, top: 105.5, south: 11, north: 10 }, { z: 521, top: 101, south: 9, north: 13 }] as readonly Peak[],
};
const H = CRAG_HILL;
export const onCrag = (x: number, z: number) => BROKEN_ROCK_ON.on && x > H.x0 && x < H.x1 && z > H.z0 - 2 && z < H.z1 + 2;
/** the hill's own surface at (x, z) */
function slope(x: number, z: number, stone = -Infinity): { side: number; top: number } {
  let ridge = -Infinity;
  for (const p of H.peaks) {
    const d = z - p.z, low = d < 0 ? H.ends.south : H.ends.north;
    ridge = Math.max(ridge, low + (p.top - low) * Math.exp(-Math.abs(d) / (d < 0 ? p.south : p.north)));
  }
  const side = Math.abs(x - H.x - 0.5 * Math.sin(z * 0.31));
  return { side, top: Math.max(H.foot + (ridge - H.foot) * Math.exp(-Math.pow(side / H.wide, 1.25)), stone + 0.7) };
}
/** On the yard's side: where along x, and at what height, the hill leaves the wall. */
export function hillFoot(hf: Heightfield, z: number): { x: number; y: number } | null {
  for (let x = H.x0; x < H.x; x += 0.25) { const { top } = slope(x, z); if (top > H.from && hf.height(x, z) > top) return { x, y: top }; }
  return null;
}
/** the hill's height at (x, z) where the ground stands at `y`; `stone`: the top of a stone buried there */
export function hillY(x: number, z: number, y: number, stone = -Infinity): number {
  if (!onCrag(x, z) || y <= H.from) return y;
  const { side, top } = slope(x, z, stone);
  const part = smoothstep(H.z0, H.z0 + 5, z) * (1 - smoothstep(H.z1 - 9, H.z1, z)) * smoothstep(H.from, H.from + 9, y);
  // (its walls only ever lose rock: nothing may lean out over the yard or the river)
  const to = side > 3.9 ? Math.min(y, top) : side > 3.2 ? Math.min(y, top) + (top - Math.min(y, top)) * (3.9 - side) / 0.7 : top;
  return y + (to - y) * part;
}
/** the tops of the stones buried in the crag, by place */
export function stones(level: Level, hf: Heightfield) {
  const near = level.solids.filter((s) => s.tag !== 'trunk' && onCrag((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) && hf.height((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) > s.box.max.y).map((s) => s.box);
  return (x: number, z: number) => near.reduce((t, { min, max }) => (x > min.x - 1.1 && x < max.x + 1.1 && z > min.z - 1.1 && z < max.z + 1.1 ? Math.max(t, max.y) : t), -Infinity);
}
/** What grows on the crag, as it is drawn: moved up or down with the hill. New records; the level keeps its own. */
export function onHill(level: Level, solids: readonly Solid[]): { solids: Solid[]; decor: Decor[] } {
  const hf = new Heightfield(level.terrain), buried = stones(level, hf);
  const by = (x: number, z: number, y: number) => { const g = hf.height(x, z); return Math.abs(y - g) > 4 ? 0 : hillY(x, z, g, buried(x, z)) - g; };
  return {
    solids: solids.map((s) => {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2;
      if (s.tag !== 'trunk' || !onCrag(x, z)) return s;
      const d = by(x, z, s.box.min.y);
      return d ? { ...s, box: { min: { ...s.box.min, y: s.box.min.y + d }, max: { ...s.box.max, y: s.box.max.y + d } } } : s;
    }),
    decor: level.decor.map((d) => {
      if (!onCrag(d.pos.x, d.pos.z)) return d;
      const up = by(d.pos.x, d.pos.z, d.pos.y);
      return up ? { ...d, pos: { ...d.pos, y: d.pos.y + up } } : d;
    }),
  };
}
