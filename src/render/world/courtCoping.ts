import type { Solid } from '../../core/contract';

/** Render a flush collision-only split as the original uninterrupted wall.
 * Keep its id (mortar seed), tag (gatehouse or yard detailing) and foot.
 * Don't change the actual level, or hide unmatched or ambiguous caps. */
export function courtCourses(solids: Solid[]): Solid[] {
  const isCap = (s:Solid) => s.tag === 'court-coping' || s.tag === 'hall-eave';
  const caps = solids.filter(isCap);
  if (!caps.length) return solids;
  const courses = new Map<Solid, Solid>();
  const joined = new Set<Solid>();
  for (const cap of caps) {
    const { min:a, max:b } = cap.box;
    const bases = solids.filter(s => {
      if (isCap(s)) return false;
      if (cap.tag === 'hall-eave' && (s.tag !== 'wall-post' || s.group !== cap.group || s.material !== cap.material)) return false;
      const { min, max } = s.box;
      return Math.abs(max.y-a.y)<1e-5 && min.x===a.x && min.z===a.z && max.x===b.x && max.z===b.z;
    });
    if (bases.length !== 1 || courses.has(bases[0])) continue;
    const base = bases[0];
    courses.set(base, {...base, box: {min:base.box.min, max:b}});
    joined.add(cap);
  }
  return solids.filter(s => !joined.has(s)).map(s => courses.get(s) ?? s);
}
