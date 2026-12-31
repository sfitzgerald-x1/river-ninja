/** A wait that is given up only at a standstill. A stalled request must never keep him behind the veil, but a clock that
 *  runs from the start also gives up on a slow phone that is hard at work: it lost the forest it had already downloaded,
 *  or began the run while trees were still being planted. So whoever gets on with the loading says `moved()`: a piece of
 *  a file has come, a slice of the building is done. (A whole file that has come tells itself.) Counted in ticks and not by the time: a page that is busy gets none. */
const TICK = 500;
let moves = 0;
export const moved = (): void => { moves++; };

/** Calls `end` once nothing has moved for `ms`. Returns what calls it off. */
export function atStandstill(ms: number, end: () => void): () => void {
  let seen = moves, still = 0;
  const files = typeof PerformanceObserver === 'undefined' ? undefined : new PerformanceObserver(moved);
  files?.observe({ type: 'resource' });
  const off = () => { clearInterval(clock); files?.disconnect(); };
  const clock = setInterval(() => {
    still = moves === seen ? still + TICK : 0;
    seen = moves;
    if (still < ms) return;
    off();
    end();
  }, TICK);
  return off;
}
