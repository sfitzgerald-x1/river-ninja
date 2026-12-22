// THE LEDGE OUTSIDE THE HOLLOW RONIN's FORT, CLOSED (the lead, 2026-12-22; journey only). East of his court, between its wall of
// rock and the river, a shelf stood at 65.5 – 66 m, 10 m wide, from the open hillside at z 470 to the waterfall. The movement
// audit's real player hopped onto it from the gatehouse's top, walked it north, and jumped over the shut seal's corner to
// (74, 61.5, 549), without Phase, on seeds 1 and 100.
//
//  (1) THE RIDGE: the shelf becomes a ridge of rock, 6 m higher along its middle (x 70), 53° on both sides (he stands on 50.7 at
//      the most) and 60° on the last step to the crest: at 53° there too, the motor's lip rule held him in a strip beside the cap. A crest is level ground on its very line, so a slide-off CAP STONE (`Solid.slideTop`) lies along it: it sheds a
//      body to either side, to the river's lower reach or back down into the court; its north end is shut by (2).
//  (2) THE ROCK WEST OF THE FALL (x 54 – 72, z 538 – 546) stands 68 – 75 m high on most seeds and is missing or broken on 2, 3, 8,
//      9, 10 and 100, where the low ground beside the seal ran on under it: raised to the same height on all.
// The fort, the court inside it, the seal and the waterfall are not touched. LAST in `buildJourney` (before the stretch).
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';

export const RONIN_LEDGE = {
  on: true,
  z0: 470,
  z1: 536,
  /** the ridge's heights by column; from z `narrow` on the river has its east columns already */
  ridge: [[66, 65.5], [68, 68.2], [70, 71.6], [72, 68.2], [74, 65.5], [76, 62.8]] as [number, number][],
  narrow: { z: 530, x: 72 },
  cap: { x: 70, half: 0.725, y0: 66, y1: 72, tag: 'ledge-cap' },
  /** the rock west of the fall: [row, height], raised only */
  rock: { x0: 54, x1: 72, rows: [[538, 75.4], [540, 73.3], [542, 71.3], [544, 69.9], [546, 68.4]] as [number, number][] },
};
export type RoninLedgeRecord = { edited: number[]; removed: { solids: number[]; decor: number[] }; standing: string[]; cap: number };
export const RONIN_LEDGE_OF = new WeakMap<Level, RoninLedgeRecord>();

export function closeRoninLedge(level: Level): void {
  const R = RONIN_LEDGE;
  if (!R.on || RONIN_LEDGE_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const edited = new Set<number>();
  const set = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (Math.abs(H[i] - y) > 1e-6) (H[i] = y), edited.add(i);
  };
  for (let z = R.z0; z <= R.z1; z += cs) for (const [x, y] of R.ridge) if (z < R.narrow.z || x <= R.narrow.x) set(x, z, y);
  for (const [z, y] of R.rock.rows) for (let x = R.rock.x0; x <= R.rock.x1; x += cs) if (H[at(x, z)] < y) set(x, z, y);
  const hf = new Heightfield(t);
  if (t.paint) for (const i of edited) if (hf.slopeDeg(t.originX + (i % t.cols) * cs, t.originZ + Math.floor(i / t.cols) * cs) > 35) t.paint[i] = 2;

  // what stood on the changed ground: trees, rocks and decor go; anything built is reported, never moved
  const on = (x: number, z: number) => {
    const k = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(k + o));
  };
  const removed = { solids: [] as number[], decor: [] as number[] };
  const standing: string[] = [];
  level.solids = level.solids.filter((s) => {
    const { min, max } = s.box;
    const nx = Math.max(1, Math.ceil(max.x - min.x));
    const nz = Math.max(1, Math.ceil(max.z - min.z));
    let hit = false;
    for (let i = 0; !hit && i <= nx; i++) for (let j = 0; !hit && j <= nz; j++) hit = on(min.x + ((max.x - min.x) * i) / nx, min.z + ((max.z - min.z) * j) / nz);
    if (!hit) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return removed.solids.push(s.id), false;
    standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z) || (removed.decor.push(d.id), false));
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);

  const c = R.cap;
  const id = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  level.solids.push({ leg: 3, id, box: { min: { x: c.x - c.half, y: c.y0, z: R.z0 - c.half }, max: { x: c.x + c.half, y: c.y1, z: R.rock.rows[0][0] } }, material: 'rock', tag: c.tag, slideTop: true });
  RONIN_LEDGE_OF.set(level, { edited: [...edited], removed, standing, cap: id });
}
