// The leg's post-stretch jobs (the terrain coder's hook, `LegStructures.postStretch`): registered once each. An ordinary
// property: a leg's structures are spread into variants (`{ ...s, late: [...] }`) and the jobs must go with them; a test
// that CLONES a leg's structures (`structuredClone`, which cannot copy a function) clones them without the jobs
// (`cloneStructures`, stretch.testkit.ts).
import type { PostStretchJob } from '../ascent/journey';
import type { LegStructures } from './types';

export function addPostStretch(out: LegStructures, job: PostStretchJob): void {
  if (!(out.postStretch ??= []).includes(job)) out.postStretch.push(job);
}
