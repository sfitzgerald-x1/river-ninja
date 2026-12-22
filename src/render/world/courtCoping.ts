import type { Solid } from '../../core/contract';

/** Render a flush collision-only split as the original uninterrupted wall.
 * Keep its id (mortar seed), tag (gatehouse or yard detailing) and foot.
 * Don't change the actual level, or hide unmatched or ambiguous caps.
 * The outer fortress wall carries two strips on each wall and one over the front of each tower (`fortressCap.ts`): there a cap belongs
 * to the wall of its own width whose outline it lies in, and several may share one. */
export function courtCourses(solids: Solid[]): Solid[] {
  const isCap = (s:Solid) => s.tag === 'court-coping' || s.tag === 'hall-eave' || s.tag === 'fortress-coping';
  const caps = solids.filter(isCap);
  if (!caps.length) return solids;
  const courses = new Map<Solid, Solid>();
  const joined = new Set<Solid>();
  for (const cap of caps) {
    const { min:a, max:b } = cap.box, strip = cap.tag === 'fortress-coping';
    const bases = solids.filter(s => {
      if (isCap(s)) return false;
      if (cap.tag === 'hall-eave' && (s.tag !== 'wall-post' || s.group !== cap.group || s.material !== cap.material)) return false;
      const { min, max } = s.box;
      if (Math.abs(max.y-a.y)>=1e-5 || min.x!==a.x || max.x!==b.x) return false;
      return strip ? s.material === cap.material && min.z<=a.z && max.z>=b.z : min.z===a.z && max.z===b.z;
    });
    if (bases.length !== 1 || (courses.has(bases[0]) && !strip)) continue;
    const base = bases[0];
    courses.set(base, {...base, box: {min:base.box.min, max:{...base.box.max, y:b.y}}});
    joined.add(cap);
  }
  return solids.filter(s => !joined.has(s)).map(s => courses.get(s) ?? s);
}
