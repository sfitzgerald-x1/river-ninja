/** Note that `id` has a moment at `at`, and let go of every moment more than `keep` s before `now`. Some actors take a new id
 *  each time they appear (a wisp, each rise), so a map that only ever adds would grow for the whole run. */
export function remember(moments: Map<number, number>, id: number, at: number, now: number, keep: number) {
  for (const [old, t] of moments) if (t < now - keep) moments.delete(old);
  moments.set(id, at);
}
