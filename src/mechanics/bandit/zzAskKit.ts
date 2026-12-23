// PROOF ONLY, never to be merged: what the gentle planners' questions cost, for Perf: put before the copies of the stair's, the roof's and the search's tests.
import { afterAll } from 'vitest';
import { GRID, GroundPlanner, PENDING } from './groundPath';
type P = { gentle: boolean; phys: object; spend(u: number, c?: boolean): boolean; path(...a: unknown[]): unknown };
/** `units`: GRID.askWork for this file (100 = as before: stepWork alone). */
export function measure(name: string, units: number): void {
  (GRID as { askWork: number }).askWork = units;
  const proto = GroundPlanner.prototype as unknown as P, spend = proto.spend, path = proto.path;
  let now = -1, world: object | null = null, work = 0, ms = 0, inside = false;
  const works: number[] = [], times: number[] = [], waits: number[] = [], open = new Map<P, number>();
  const close = () => { if (work > 0) { works.push(work); times.push(ms); } work = ms = 0; };
  proto.spend = function (this: P, u, c) { const ok = spend.call(this, u, c); if (ok && this.gentle && inside) work += u; return ok; };
  proto.path = function (this: P, ...a) {
    const t = a[3] as number | null | undefined;
    if (!this.gentle || t === null || t === undefined) return path.apply(this, a);
    if (t !== now || this.phys !== world) { close(); now = t; world = this.phys; }
    inside = true; const t0 = performance.now(), r = path.apply(this, a); ms += performance.now() - t0; inside = false;
    if (r === PENDING) open.set(this, (open.get(this) ?? 0) + 1);
    else { waits.push(open.get(this) ?? 0); open.delete(this); }
    return r;
  };
  afterAll(() => {
    close();
    const s = (a: number[]) => [...a].sort((x, y) => x - y), q = (a: number[], f: number) => s(a)[Math.min(a.length - 1, Math.floor(a.length * f))] ?? 0;
    console.log(`[askwork] ${name}, ${units} units: steps with a question ${works.length}; units a step median ${q(works, 0.5).toFixed(1)}, 99 % ${q(works, 0.99).toFixed(1)}, most ${Math.max(0, ...works).toFixed(1)}; ms a step median ${q(times, 0.5).toFixed(3)}, 99 % ${q(times, 0.99).toFixed(2)}, slowest ${Math.max(0, ...times).toFixed(2)}, next ${(s(times).at(-2) ?? 0).toFixed(2)} | answers ${waits.length}: steps waited median ${q(waits, 0.5)}, 95 % ${q(waits, 0.95)}, longest ${Math.max(0, ...waits)}, all together ${waits.reduce((x, y) => x + y, 0)}; never answered ${open.size}`);
  });
}
