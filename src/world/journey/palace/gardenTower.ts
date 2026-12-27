// SUMMER's TOWER, its bare form in stone: three round platforms, one on the other, the great tree's trunk in the breach and a low broken battlement. The artists draw over it by the tags. Every place and height comes
// from `GARDEN_PLAN.tower` and is read when the garden is built, never while the modules load.
//
// EVERYTHING IS SOLID DOWN TO THE GROUND: nowhere two floors over one another, nothing hangs, nobody walks under it. It has no stair: he and they leap from platform to platform.
import { box3 } from '../../../core/math';
import { GARDEN_PLAN, type P2 } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { r3, type Site } from './templeCourt';

export const TOWER_PARTS = {
  platform: 'summer-tower', battlement: 'summer-tower-battlement', tree: 'summer-tower-tree', collapse: 'summer-tower-collapse',
  /** the foundation goes this far under the lowest ground */
  sink: 0.6,
} as const;

/** THE BATTLEMENT's STONES, small ones side by side along the top's rim, the outer face of each on it */
export function battlementStones(): P2[] {
  const { platforms, battlement: B } = GARDEN_PLAN.tower, { at: [cx, cz], r } = platforms[platforms.length - 1], out = r - B.thick * Math.SQRT1_2, step = ((B.thick / out) * 180) / Math.PI, found: P2[] = [];
  for (const [from, to] of B.walls) {
    const n = Math.max(1, Math.round((to - from) / step));
    for (let i = 0; i <= n; i++) {
      const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
      found.push([r3(cx + out * Math.cos(a)), r3(cz + out * Math.sin(a))]);
    }
  }
  return found;
}

export function gardenTower({ b }: Site): void {
  const T = GARDEN_PLAN.tower, K = TOWER_PARTS, E = SCENE_PARTS.edge, [x, z] = T.at, r = T.ring, h = T.battlement.thick / 2, top = T.platforms[T.platforms.length - 1].top;
  b.clearAround(x - r, z - r, x + r, z + r, 1, 1);
  const column = ([cx, cz]: P2, cr: number, from: number, to: number, material: 'stone' | 'wood', tag: string) =>
    b.solid(box3(r3(cx - cr), r3(from), r3(cz - cr), r3(cx + cr), to, r3(cz + cr)), material, tag, { shape: 'cylinder' });
  // (each platform stands on the one below)
  T.platforms.forEach((p, i) => column(p.at, p.r, i ? T.platforms[i - 1].top : b.low(x - r, z - r, x + r, z + r) - K.sink, p.top, 'stone', K.platform));
  column(T.trunk.at, T.trunk.r, T.platforms[0].top, T.trunk.top, 'wood', K.tree).slideTop = true;
  for (const { rect: q, top: y } of T.footholds) b.solid(box3(q.x0, r3(y - T.hold), q.z0, q.x1, y, q.z1), 'stone', E.tag);
  for (const { rect: q, base, top: y, shape } of T.collapsed) b.solid(box3(q.x0, r3(base - 0.1), q.z0, q.x1, y, q.z1), 'stone', K.collapse, shape ? { shape } : undefined);
  for (const [u, v] of battlementStones()) b.solid(box3(r3(u - h), top, r3(v - h), r3(u + h), r3(top + T.battlement.high), r3(v + h)), 'stone', K.battlement, { slideTop: true });
}
