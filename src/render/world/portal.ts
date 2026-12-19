import type { Decor, Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';

/** The pagoda's rotated ground floor is wider than its collision core.
 * Seat any garden light inside it just outside the nearest screen. Use
 * the same point for its ink footprint; never mutate the authored decor. */
export function gardenLight(d: Decor, decor: readonly Decor[], ground: Heightfield): Decor {
  if (d.kind !== 'stoneLantern' || d.tag !== 'garden') return d;
  const hall = decor.find(p => p.kind === 'pagoda' && p.tag === 'landmark' && p.leg === d.leg);
  if (!hall) return d;
  const c = Math.cos(hall.yaw), s = Math.sin(hall.yaw);
  const dx = d.pos.x - hall.pos.x, dz = d.pos.z - hall.pos.z;
  const u = dx*c - dz*s, v = dx*s + dz*c;
  // Forms.dwelling: 7.4 × (7.4 × .82); leave room for rails and lantern cap.
  const gap = .16*hall.scale + .65*d.scale;
  const du = 3.7*hall.scale + gap - Math.abs(u), dv = 3.7*.82*hall.scale + gap - Math.abs(v);
  if (du <= 0 || dv <= 0) return d;
  const offset = du < dv ? Math.sign(u || 1)*du : Math.sign(v || 1)*dv;
  const x = d.pos.x + offset*(du < dv ? c : s), z = d.pos.z + offset*(du < dv ? -s : c);
  return { ...d, pos: { x, y: ground.height(x,z), z } };
}

/** Pure placement data. Call alongside the decor emitter; the builder owns IDs.
 * No scene or renderer is needed to put the posts in the physics world. */
export function portalPosts(d: Decor, field?: Heightfield): Omit<Solid, 'id'>[] {
  const gate = d.kind === 'pagoda' && d.tag === 'temple-gate';
  if (!gate && d.kind !== 'torii') return [];
  const { scale, pos, yaw } = d;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const tag = gate ? 'temple-gate-post' : d.tag === 'ronin' ? 'ronin-post' : 'torii-post';
  const r = (gate ? .425 : .23) * scale;
  const top = pos.y + (gate ? 4.9 : 4.76) * scale;
  const posts: Omit<Solid, 'id'>[] = [];
  for (const u of gate ? [-3.45, 3.45] : [-2.09, 2.09]) for (const v of gate ? [-1, 1] : [0]) {
    const x = pos.x + (u * c + v * s) * scale, z = pos.z + (v * c - u * s) * scale;
    // Keep the lintel level, but extend each foot to the downhill side of its footprint.
    let base = pos.y;
    if (field) for (const dx of [-r, 0, r]) for (const dz of [-r, 0, r]) {
      base = Math.min(base, field.height(x + dx, z + dz));
    }
    posts.push({ material: 'wood', tag, shape: 'cylinder', box: {
      min: { x: x - r, y: base, z: z - r }, max: { x: x + r, y: top, z: z + r },
    } });
  }
  return posts;
}

export const isPortalPost = (s: Solid) =>
  s.tag === 'temple-gate-post' || s.tag === 'torii-post' || s.tag === 'ronin-post';
