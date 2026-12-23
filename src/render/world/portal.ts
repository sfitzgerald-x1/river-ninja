import type { Decor, Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';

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

// Use the same millimetre tolerance for the tunnel batch and the fallback
// shafts. A sanmon post can finish below the roof base (4.90) on steps
// but still meet the underside of its gold bracket (4.295).
export function matchingPost(posts: readonly Solid[], post: Omit<Solid,'id'>, scale: number) {
  const {min,max}=post.box;
  return posts.find(({box})=>Math.abs(box.min.x+box.max.x-min.x-max.x)<.01 &&
    Math.abs(box.min.z+box.max.z-min.z-max.z)<.01 &&
    box.max.y>=max.y-(post.tag==='temple-gate-post'?.605*scale:0)-.01 && box.min.y<max.y);
}

export const isPortalPost = (s: Solid) =>
  s.tag === 'temple-gate-post' || s.tag === 'torii-post' || s.tag === 'ronin-post';
