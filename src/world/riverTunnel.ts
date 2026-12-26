// THE BROOK COMES OUT OF THE VALLEY SIDE (the user, of a brook that simply began in the grass of the summer wood with a round end: "have it go
// into a tunnel in the valleyside"). The brook's first point moves 19 m up, through the wood to the foot of the valley side and on into a
// short cave under a natural arch. The water runs OUT of it, as it always ran: down to the farm and over its little fall.
//  - THE BED is dug on `rows` from the old start to the cave's end, in the line the brook already has. Only lowered, never raised.
//  - THE CAVE: the ground is a heightfield, so the bed's last two columns make a slot open to the sky; `roof` closes it with rock
//    (slide-off tops, far under the hillside's own height beside them). It ends after `end` − `mouth` m against solid rock, and is as
//    wide and high as a body needs to turn round and walk out again.
//  - The hillside over it is drawn as it was, with the arch in it: `src/render/world/tunnelMouth.ts`.
// The last step of `buildJourney`, after every wood is planted and every id given: what stood on the dug ground goes, nothing else moves.
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { STRETCH_OF } from './stretchRecord';

export const RIVER_TUNNEL_ON = { on: true };
export const RIVER_TUNNEL = {
  /** where the brook began: [x, z] */
  start: [58, 121] as const,
  /** its new points upstream of that, from the cave's end down: x, z, width, the water's height over the old start's */
  points: [[77.4, 121, 3, 0.42], [72.6, 121, 3, 0.36], [68, 121.1, 3.1, 0.27], [63, 120.95, 3, 0.14]] as readonly (readonly [number, number, number, number])[],
  /** the dug columns and rows of the ground's 2 m grid, and how far under the water the bed lies */
  dug: { x0: 60, x1: 76, rows: [120, 122] as readonly number[], deep: 0.44 },
  /** the cave: its mouth's plane, its end, the middle, the ceiling over the water */
  mouth: 72.7, end: 76.2, z: 121, half: 1.75, high: 3.3,
  /** the rock over the slot, in ledges that climb with the hillside: where each one's face stands (it reaches back to the next), and its top */
  roof: [[72.4, 28.7], [72.95, 30.3], [73.7, 32.3], [74.7, 34.4], [75.8, 36.8], [76.9, 39]] as readonly (readonly [number, number])[],
  roofEnd: 77.9,
  /** the rock on both sides of the mouth: z0, z1 */
  jambs: [[118.2, 119.3], [122.7, 123.8]] as readonly (readonly [number, number])[],
  roofZ: [118.2, 123.8] as const,
  plants: [
    ['grass', 'fern', 71.3, 123.7, 1.25], ['grass', 'fern', 70.4, 118.7, 1.2], ['grass', 'fern', 71.6, 118.6, 1], ['reeds', '', 69.6, 122.9, 0.8], ['reeds', '', 66.4, 119.5, 0.75],
    ['grass', 'fern', 67.2, 123.5, 1.1], ['grass', 'fern', 63.4, 118.9, 1.15], ['reeds', '', 62.2, 122.9, 0.7], ['grass', 'fern', 60.2, 119.2, 1],
  ] as readonly (readonly ['grass' | 'reeds', string, number, number, number])[],
  /** stones lying half sunk in the water and at its edge: x, z, radius, top over the water */
  boulders: [[70.5, 119.75, 0.62, 0.5], [71.2, 122.95, 0.72, 0.62], [68.9, 122.6, 0.46, 0.34], [65.9, 119.7, 0.55, 0.42], [63.9, 122.5, 0.4, 0.28]] as readonly (readonly [number, number, number, number])[],
  id: -5200,
  tag: 'river-tunnel',
} as const;

/** the brook that starts there, or null */
const brookOf = (level: Level) => level.rivers.find((r) => Math.hypot(r.points[0].x - RIVER_TUNNEL.start[0], r.points[0].y - RIVER_TUNNEL.start[1]) < 0.6 && r.flow > 0);

export function openRiverTunnel(level: Level): number {
  if (!RIVER_TUNNEL_ON.on) return 0;
  const R = RIVER_TUNNEL, brook = brookOf(level), t = level.terrain, cs = t.cellSize;
  if (!brook) return 0;
  const y0 = brook.surfaceY[0], old = Float64Array.from(t.heights);
  const line = [...R.points.map(([x, z, w, up]) => ({ x, z, w, y: y0 + up })), { x: brook.points[0].x, z: brook.points[0].y, w: brook.widths[0], y: y0 }];
  const water = (x: number) => { const i = Math.max(1, line.findIndex((q) => q.x <= x)), a = line[i - 1], b = line[i]; return b.y + (a.y - b.y) * Math.max(0, Math.min(1, (x - b.x) / (a.x - b.x))); };
  for (const z of R.dug.rows) for (let x = R.dug.x0; x <= R.dug.x1; x += cs) {
    const i = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
    t.heights[i] = Math.min(t.heights[i], water(x) - R.dug.deep);
  }
  brook.points = [...R.points.map(([x, z]) => ({ x, y: z })), ...brook.points];
  brook.widths = [...R.points.map((q) => q[2]), ...brook.widths];
  brook.surfaceY = [...R.points.map((q) => y0 + q[3]), ...brook.surfaceY];

  // what stood on ground that moved goes; its ids stay unused
  const was = new Heightfield({ ...t, heights: Array.from(old) }), now = new Heightfield(t);
  const on = (x: number, z: number) => Math.abs(now.height(x, z) - was.height(x, z)) > 0.02;
  const rec = STRETCH_OF.get(level), replaced = rec ? (rec.replaced ??= []) : [], by = 'the brook out of the valley side';
  level.solids = level.solids.filter((s) => {
    if (s.tag !== 'trunk' || !on((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) return true;
    replaced.push({ kind: 'solid', id: s.id, by, removed: true });
    return false;
  });
  level.decor = level.decor.filter((d) => {
    if (!on(d.pos.x, d.pos.z)) return true;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });

  // the rock over the slot and beside the mouth; what is drawn there takes its shape from these very boxes
  const ceiling = water(R.mouth) + R.high;
  const rock = { leg: 2, tag: R.tag, material: 'rock', climbable: false, slideTop: true } as const;
  const roof: Solid[] = [
    ...R.roof.map(([x0, top], k) => box3(x0, ceiling, R.roofZ[0], R.roof[k + 1]?.[0] ?? R.roofEnd, top, R.roofZ[1])),
    ...R.jambs.map(([z0, z1]) => box3(R.roof[0][0], ceiling - R.high - 1, z0, 73.6, ceiling, z1)),
  ].map((box, k) => ({ ...rock, id: R.id - k, box }));
  const rocks = R.boulders.map(([x, z, r, top], k): Solid => ({ id: R.id - roof.length - k, leg: 2, tag: R.tag, material: 'rock', shape: 'cylinder', climbable: false, box: box3(x - r, Math.min(now.height(x, z), water(x)) - 0.7, z - r, x + r, water(x) + top, z + r) }));
  roof.push(...rocks);
  level.solids.push(...roof);
  // a few ferns and reeds at the new banks (numbers after the last one used)
  let id = level.decor.reduce((m, d) => Math.max(m, d.id), 0);
  for (const [kind, tag, x, z, scale] of R.plants) {
    id++;
    level.decor.push({ id, leg: 2, kind, ...(tag ? { tag } : {}), pos: { x, y: now.height(x, z), z }, yaw: (id * 2.4) % 6.283, scale, seed: id * 71 });
    replaced.push({ kind: 'decor', id, by, added: true });
  }
  for (const s of roof) replaced.push({ kind: 'solid', id: s.id, by, added: true });
  return roof.length;
}
