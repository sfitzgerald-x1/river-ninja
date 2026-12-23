// Shared helper for `forestTops.test.ts` and `dugout.test.ts` (extracted so importing `highTops` never runs `forestTops.test.ts`'s 12 night rows).
import { MAX_WALK_SLOPE_DEG, type Level, type Solid } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { FOREST_HUNT, huntReach, inPolygon } from './forestHunt';

const REACH = 2.0;
const SHEER = 6.8;
const BODY = 0.6;
export function highTops(L: Level): { solids: { s: Solid; top: number; over: number; verdict: string }[]; bad: string[]; cells: number } {
  const hunt = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
  const hf = new Heightfield(L.terrain);
  // (ground a hunter can ARRIVE on: walkable AND in the body's reach between the open edges — the hunt's bounds now run into the
  // rock on the closed edges, where a walkable patch on the spur's knife is no ground anyone reaches: the lead's wording)
  const reach = huntReach(L);
  const walk = (x: number, z: number) => hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG && reach.has(x, z);
  const B = hunt.bounds;
  const xs = B.map((p) => p.x);
  const zs = B.map((p) => p.z);
  const overlaps = (s: Solid) => {
    if (s.box.max.x < Math.min(...xs) || s.box.min.x > Math.max(...xs) || s.box.max.z < Math.min(...zs) || s.box.min.z > Math.max(...zs)) return false;
    for (let x = s.box.min.x; x <= s.box.max.x + 1e-9; x += Math.max(0.25, (s.box.max.x - s.box.min.x) / 8))
      for (let z = s.box.min.z; z <= s.box.max.z + 1e-9; z += Math.max(0.25, (s.box.max.z - s.box.min.z) / 8)) if (inPolygon(B, x, z)) return true;
    return false;
  };
  const solids: { s: Solid; top: number; over: number; verdict: string }[] = [];
  const bad: string[] = [];
  for (const s of L.solids.filter(overlaps)) {
    const top = s.box.max.y;
    const w = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
    const covered = L.solids.some((q) => q !== s && q.box.min.y >= top - 0.05 && q.box.min.y < top + 1.8 && q.box.max.x > s.box.min.x && q.box.min.x < s.box.max.x && q.box.max.z > s.box.min.z && q.box.min.z < s.box.max.z);
    // the walkable ground in the 1.5 m ring round its footprint (and under it, where the ground stands through it)
    let hi = -Infinity;
    for (let x = s.box.min.x - 1.5; x <= s.box.max.x + 1.5 + 1e-9; x += 0.5)
      for (let z = s.box.min.z - 1.5; z <= s.box.max.z + 1.5 + 1e-9; z += 0.5) {
        const d = Math.hypot(Math.max(0, s.box.min.x - x, x - s.box.max.x), Math.max(0, s.box.min.z - z, z - s.box.max.z));
        if (d > 1.5 || !walk(x, z)) continue;
        hi = Math.max(hi, hf.height(x, z));
      }
    const over = top - hi;
    const verdict = w < BODY ? 'not standable (narrow)' : covered ? 'not standable (covered)' : over <= REACH ? 'answered' : over >= SHEER ? 'not standable (sheer)' : 'HIGH';
    solids.push({ s, top, over, verdict });
    if (verdict === 'HIGH') bad.push(`#${s.id} ${s.tag ?? s.material} top ${top.toFixed(2)}, ${over.toFixed(2)} m over the ground beside it`);
  }
  // the terrain cells of the floor
  let cells = 0;
  for (let x = Math.floor(Math.min(...xs)) + 0.5; x < Math.max(...xs); x += 1)
    for (let z = Math.floor(Math.min(...zs)) + 0.5; z < Math.max(...zs); z += 1) {
      if (!inPolygon(B, x, z) || !walk(x, z)) continue;
      cells++;
      const h = hf.height(x, z);
      let near = false;
      let hi3 = -Infinity;
      for (let dx = -3; dx <= 3 && !near; dx += 0.5)
        for (let dz = -3; dz <= 3; dz += 0.5) {
          const d = Math.hypot(dx, dz);
          if (d < 0.5 || d > 3 || !walk(x + dx, z + dz)) continue;
          const g = hf.height(x + dx, z + dz);
          if (d <= 1.5 && g >= h - REACH) {
            near = true;
            break;
          }
          if (g < h) hi3 = Math.max(hi3, g);
        }
      if (!near && h - hi3 < SHEER) bad.push(`terrain (${x}, ${h.toFixed(2)}, ${z}): no walkable ground within 1.5 m less than ${REACH} m below it`);
    }
  return { solids, bad, cells };
}

