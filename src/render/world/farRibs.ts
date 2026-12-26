// THE FAR HILL NORTH-EAST OF THE AUTUMN WAYSTATION (the user: "the valley shape in the distance here is a bit unnatural"; then: "now its
// convex, it should be more of a proper steep hill shape"; of two proposals he took "a chain with a second, lower peak"). The side field's crest
// ran down to the plateau in one line. Here it is a chain of two hills: steep under their summits, running out wider and flatter toward the foot, no
// belly and no overhang on the skyline.
// A SKYLINE is the highest point along each line of sight, so the outline is set where it is seen from, his roof (`eye`), and the ground is
// built under it: along `ridge` it reaches that outline exactly, on either side it falls away in spurs and hollows, never above it.
// The far fields are drawn only (`Level.farTerrain`: no body, no ray, no validator reads them) and the level's own numbers stay; the mesh
// (`farGround`) and the pines on it (`crestPines`) both read the shaped field. The seam to the playable ground does not move.
import type * as T from 'three';
import type { Level, TerrainData } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import { BROKEN_ROCK_ON } from './brokenRock';

/** a summit as he sees it: its bearing and height (degrees), the height its flanks run out to on the right and left, and how fast (degrees) */
interface Summit { at: number; high: number; right: number; left: number; fallRight: number; fallLeft: number; ridge: number }
const SUMMITS: readonly Summit[] = [
  { at: 34.2, high: 31.4, right: 16, left: 23, fallRight: 6, fallLeft: 5.5, ridge: 206 },
  { at: 25.2, high: 25, right: 14, left: 14, fallRight: 7, fallLeft: 6.5, ridge: 178 },
];
export const FAR_HILL = { eye: { x: 39.4, y: 50.6, z: 377.6 }, x: 150, z0: 500, z1: 980, fade: 45, from: 4, full: 22 };
const fract = (v: number) => v - Math.floor(v);
const hash = (i: number, k: number) => fract(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);
/** 0 … 1 along a line, uneven, smooth */
function wave(t: number, k: number): number {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hash(i, k) * (1 - u) + hash(i + 1, k) * u;
}
/** a summit's outline at a bearing, degrees over the level: concave on both flanks, a little broken */
export function outline(s: Summit, bearing: number): number {
  const d = bearing - s.at, low = d < 0 ? s.right : s.left, fall = d < 0 ? s.fallRight : s.fallLeft, a = Math.abs(d);
  return low + (s.high - low) * Math.exp(-a / fall) - 0.55 * wave(bearing * 0.9, 5) * smoothstep(0.4, 3, a) - 0.25 * wave(bearing * 2.7, 6);
}
/** the drawn height of the far ground at (x, z), where the level has `y` */
export function farHill(x: number, z: number, y: number): number {
  const F = FAR_HILL, off = x - F.x;
  if (off <= 0) return rimY(x, z, y); // (the seam: the playable rim's own drawn edge)
  if (off <= F.from || z <= F.z0 || z >= F.z1) return y;
  const dx = x - F.eye.x, dz = z - F.eye.z, far = Math.hypot(dx, dz), bearing = (Math.atan2(dx, dz) * 180) / Math.PI;
  let to = -Infinity;
  for (const s of SUMMITS) {
    // (its ridge stands over the field at its own summit and draws nearer to the valley along the right flank)
    const line = s.ridge - 1.1 * Math.max(0, s.at - bearing) * 2.2, away = x - Math.max(F.x + 14, line), side = Math.abs(away);
    // spurs run down from the summit, hollows between them: they only take away, and nothing on the ridge itself
    const turn = Math.atan2(z - 640, x - s.ridge) * 2.9 + 1.7 * wave(z / 34, 7), spur = 1 - Math.abs(2 * fract(turn) - 1);
    const down = side * (away > 0 ? 1.05 : 0.62) + smoothstep(2, 26, side) * (15 * (1 - spur) + 5 * wave(z / 9 + x / 17, 8));
    to = Math.max(to, F.eye.y + far * Math.tan((outline(s, bearing) * Math.PI) / 180) - down);
  }
  const part = smoothstep(F.from, F.full, off) * smoothstep(F.z0, F.z0 + F.fade, z) * (1 - smoothstep(F.z1 - F.fade, F.z1, z));
  return y + (clamp(to, 40, 320) - y) * part;
}
/** THE PLAYABLE GROUND's RIM in front of the hill's right flank, as drawn: no higher than the flank, or it would stand in it as a bump. Far over
 *  any place he comes to (|x| 126 at most; here x 138 and more); the ground itself keeps its height. */
export function rimY(x: number, z: number, y: number): number {
  const F = FAR_HILL, dx = x - F.eye.x, dz = z - F.eye.z, bearing = (Math.atan2(dx, dz) * 180) / Math.PI;
  if (!BROKEN_ROCK_ON.on || x < 138 || x > F.x || z < 560 || z > 760) return y;
  const high = Math.max(...SUMMITS.map((s) => outline(s, bearing))), part = smoothstep(560, 580, z) * (1 - smoothstep(735, 760, z));
  return y + (Math.min(y, F.eye.y + Math.hypot(dx, dz) * Math.tan((high * Math.PI) / 180) - 1.2 - 0.5 * (F.x - x)) - y) * part;
}
/** The drawn floor's rim comes down with it: the ground's own posts do, and what lies between them follows in a straight line, as the far field's edge
 *  does (in places the floor has a point every 25 cm). */
export function lowerRim(level: Level, geometry: T.BufferGeometry): void {
  if (!level.farTerrain?.length) return;
  const p = geometry.attributes.position, t = level.terrain, cs = t.cellSize;
  const down = (c: number, r: number) => { const y = t.heights[r * t.cols + c]; return rimY(t.originX + c * cs, t.originZ + r * cs, y) - y; };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    if (x < 138 - cs || z < 560 - cs || z > 760 + cs) continue;
    const u = (x - t.originX) / cs, v = (z - t.originZ) / cs, c = clamp(Math.floor(u), 0, t.cols - 2), r = clamp(Math.floor(v), 0, t.rows - 2), f = u - c, g = v - r;
    p.setY(i, p.getY(i) + (1 - g) * ((1 - f) * down(c, r) + f * down(c + 1, r)) + g * ((1 - f) * down(c, r + 1) + f * down(c + 1, r + 1)));
  }
}
const shaped = new WeakMap<TerrainData, TerrainData>();
/** The far fields as they are drawn. */
export function farShape(level: Pick<Level, 'farTerrain'>): TerrainData[] {
  return (level.farTerrain ?? []).map((f) => {
    if (!BROKEN_ROCK_ON.on || f.originX !== FAR_HILL.x) return f;
    let out = shaped.get(f);
    if (!out) shaped.set(f, (out = { ...f, heights: f.heights.map((y: number, i: number) => farHill(f.originX + (i % f.cols) * f.cellSize, f.originZ + Math.floor(i / f.cols) * f.cellSize, y)) }));
    return out;
  });
}
