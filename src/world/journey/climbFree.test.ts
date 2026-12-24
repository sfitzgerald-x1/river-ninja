// FREE-AT-ONCE CLIMBABLE/STANDABLE SOLIDS (the user's rule + the Mechanics Lead's READY triage, 2026-12-24):
// opens the stables' trail cart, the autumn fork's rail, and the bridge rails/posts/lamps at the hamlet, snow brook,
// pond, and forest bridges, while keeping everything within 40 m of a shut gate/seal untouched.
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../ascent/journey';

describe('free-at-once standable/climbable solids (seed 1)', () => {
  const l = buildJourney(1);

  it('stables trail cart, autumn fork rail, and hamlet/snow-brook/pond/forest bridge rails & posts no longer shed him', () => {
    const freed = l.solids.filter((s) =>
      s.tag === 'stable-cart' ||
      s.tag === 'fork-rail' ||
      s.tag === 'forest-bridge-post' ||
      s.tag === 'pond-parapet' ||
      s.tag === 'pond-post' ||
      ((s.tag === 'wood-bridge-rail' || s.tag === 'wood-bridge-post' || s.tag === 'wood-bridge-lamp') &&
        ((s.box.min.z >= 115 && s.box.max.z <= 130) || (s.box.min.z >= 615 && s.box.max.z <= 635)))
    );
    expect(freed.length).toBeGreaterThan(200);
    expect(freed.filter((s) => s.slideTop || s.climbable === false).map((s) => `${s.tag}#${s.id}`)).toEqual([]);
  });

  it('held/shut solids stay untouched (stables roofs, sakura camp, sakuraHidden stones, heart well, forecourt, merlons)', () => {
    for (const tag of ['camp-watch-palisade', 'camp-watch-cap', 'heart-well-roof', 'forecourt-screen', 'merlon', 'find-stone'])
      expect(l.solids.some((s) => s.tag === tag && s.slideTop), `${tag} stays slideTop`).toBe(true);
    const stablesRoofs = l.solids.filter((s) => s.tag === 'village-roof' && s.box.min.z >= 700 && s.box.max.z <= 735);
    expect(stablesRoofs.length).toBeGreaterThan(0);
    expect(stablesRoofs.every((s) => s.slideTop), 'stables yard roofs stay slideTop for the gatekeepers lock').toBe(true);
  });
});
