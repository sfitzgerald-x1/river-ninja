// SOLID POSTS AND BEAMS FOR EVERY TORII THAT LOST ITS COLLIDERS (toriiSolid.ts):
// 1. The pond stair's three torii (x = -38, z = -75.5, -70.5, -65.5 — leg 1->2 exit stairs out of Fort 1):
//    `stairPostsOutOfSteepBands` previously stripped their six post colliders, leaving all three gates pass-through.
//    Here each post gets a round, non-climbable, slideTop cylinder from the ground up to the beam, and each gate gets a
//    non-climbable, slideTop overhead beam solid so the player cannot walk, jump, or wall-run through them — while round
//    cylinders deflect a sliding body cleanly back onto the treads with zero stuck spots.
// 2. The Hollow Ronin's sunken-shrine torii (tag 'ronin' at (41, 54.5, 482)): its two `ronin-post` cylinders were capped
//    at 0.4 m (`RONIN_POST_H`) so nobody could climb/stand on their tops to launch onto the rim; with `climbable: false`
//    and `slideTop: true` they reach full drawn post height safely, plus a `slideTop` overhead beam.
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { TORII } from '../ascent/kit';

export const TORII_SOLID_ON = { on: true };

export const TORII_SOLID = {
  /** Negative solid ID block below roninWayWoods (-5000..-5059). */
  firstId: -5100,
  lastId: -5149,
  /** Drawn beam height band relative to torii pos.y (multiplied by d.scale; matches architecture.ts:1037-1042). */
  beamY0: 3.62,
  beamY1: 5.15,
  beamHalfW: 2.82,
  beamHalfD: 0.24,
  /** Minimum post height above d.pos.y to count as a full-height solid post. */
  minPostH: 3.0,
};

export const toriiSolidAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!TORII_SOLID_ON.on || !stretch) return;
  const W = TORII_SOLID;
  const hf = new Heightfield(level.terrain);
  const replaced = (stretch.replaced ??= []);
  const solidIds = new Set(level.solids.map((s) => s.id));
  let nextId = W.firstId;
  const allocId = () => {
    while (solidIds.has(nextId)) nextId--;
    if (nextId < W.lastId) throw new Error('toriiSolid: out of negative solid ids');
    solidIds.add(nextId);
    return nextId--;
  };

  for (const d of level.decor) {
    if (d.kind !== 'torii') continue;
    const sc = d.scale;
    const cx = Math.cos(d.yaw), cz = -Math.sin(d.yaw);
    const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
    const r = (TORII.postD * sc) / 2;
    const topY = d.pos.y + TORII.postH * sc;
    let addedPost = false;

    for (const side of [-1, 1] as const) {
      const px = d.pos.x + cx * side * TORII.postX * sc;
      const pz = d.pos.z + cz * side * TORII.postX * sc;

      // Check if an existing post solid already stands here
      const existing = level.solids.find(
        (s) =>
          (s.tag === 'torii-post' || s.tag === 'ronin-post') &&
          Math.hypot((s.box.min.x + s.box.max.x) / 2 - px, (s.box.min.z + s.box.max.z) / 2 - pz) < 0.45,
      );

      if (existing) {
        // E.g. the Hollow Ronin's sunken-shrine torii (`ronin-post` capped at 0.4 m): raise in place with slideTop + climbable=false
        if (existing.box.max.y < d.pos.y + W.minPostH * sc) {
          existing.box = box3(existing.box.min.x, existing.box.min.y, existing.box.min.z, existing.box.max.x, topY, existing.box.max.z);
          existing.shape = 'cylinder';
          existing.climbable = false;
          existing.slideTop = true;
          replaced.push({ kind: 'solid', id: existing.id, by: 'toriiSolid' });
          addedPost = true;
        }
        continue;
      }

      // Missing post (e.g. the pond stair's 3 torii): add a round non-climbable slideTop cylinder from ground up to the beam
      let gMin = Infinity, gMax = -Infinity;
      for (const ox of [-r, 0, r]) {
        for (const oz of [-r, 0, r]) {
          const gy = hf.height(px + ox, pz + oz);
          if (gy < gMin) gMin = gy;
          if (gy > gMax) gMax = gy;
        }
      }
      const post: Solid = {
        id: allocId(),
        leg: d.leg ?? (d.pos.z < -20 ? 1 : d.pos.z < 240 ? 2 : 3),
        box: box3(px - r, Math.min(gMin, d.pos.y) - 0.8, pz - r, px + r, Math.max(gMax, d.pos.y) + TORII.postH * sc, pz + r),
        material: 'wood',
        tag: d.tag === 'ronin' ? 'ronin-post' : 'torii-post',
        shape: 'cylinder',
        climbable: false,
        slideTop: true,
      };
      level.solids.push(post);
      addedPost = true;
    }

    // Add a non-climbable slideTop overhead beam solid for any torii we made solid (blocks jumping/wall-running through the beam without creating a perch)
    if (addedPost) {
      const hw = W.beamHalfW * sc, hd = W.beamHalfD * sc;
      const ex = Math.abs(cx) * hw + Math.abs(fx) * hd;
      const ez = Math.abs(cz) * hw + Math.abs(fz) * hd;
      const beam: Solid = {
        id: allocId(),
        leg: d.leg ?? (d.pos.z < -20 ? 1 : d.pos.z < 240 ? 2 : 3),
        box: box3(d.pos.x - ex, d.pos.y + W.beamY0 * sc, d.pos.z - ez, d.pos.x + ex, d.pos.y + W.beamY1 * sc, d.pos.z + ez),
        material: 'wood',
        tag: 'torii-top',
        climbable: false,
        slideTop: true,
      };
      level.solids.push(beam);
    }
  }
};
