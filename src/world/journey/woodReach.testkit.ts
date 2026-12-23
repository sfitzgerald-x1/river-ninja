// WHAT A PLANTED WOOD TAKES FROM THE PLACES HE CAN REACH round a fort (the reach table's own search and domain, `reachedPins`):
// the same level without the wood and with it, compared cell by cell. A cell keeps its identity when a trunk pushes its sample
// 0.35 m to one side, so that is not counted as a place lost and another gained. For any late wood that only adds solids.
import type { Level, Solid } from '../../core/contract';
import { reachFrom } from '../ascent/reachPins.testkit';

/** The farthest a cell's centre can be from the side of the trunk that takes its footing: the search tries the centre and four
 *  samples 0.35 m off it each way, and a body 0.5 m square must fit at one (0.35 √2 + 0.25 √2). */
export const TRUNK_TAKES = 0.6 * Math.SQRT2 + 0.01;

export interface WoodReach {
  /** places reached without the wood / with it */
  off: number;
  on: number;
  /** reached only with the wood: must be none */
  gained: string[];
  /** reached only without it: `trunk` = metres from the cell's centre to the nearest new trunk's side; `blocked` = there is no
   *  footing there any more (false: it stands, but he no longer gets to it: the wood cut it off); `beside` = how many of its 8
   *  neighbours he still reaches, `before` = how many he reached without the wood */
  lost: { x: number; z: number; y: number; trunk: number; blocked: boolean; beside: number; before: number }[];
}

export function woodReach(off: Level, on: Level, fort: number, trunks: readonly Solid[]): WoodReach {
  const f = off.forts.find((q) => q.id === fort)!;
  const b = f.bounds;
  const dom = { x0: b.min.x - 60, z0: b.min.z - 60, x1: b.max.x + 60, z1: b.max.z + 60 };
  const places = (L: Level) => {
    const g = L.forts.find((q) => q.id === fort)!;
    const cl = reachFrom(L, dom, [...(g.gate ? [g.gate] : []), ...(g.seal ?? [])]);
    const stands = new Set<string>();
    const reached = new Map<string, { x: number; z: number; y: number }>();
    const cells = new Set<string>();
    cl.nodes.forEach((n, i) => {
      const c = Math.floor(n.x - dom.x0), r = Math.floor(n.z - dom.z0);
      // (which piece he stands on, by its box: a number shifts with whatever is built before it)
      const on = n.solid ? Object.values(n.solid.box).flatMap((v) => [v.x, v.y, v.z]).map((v) => v.toFixed(3)).join(' ') : 'ground';
      const key = `${c},${r},${n.y.toFixed(2)},${on}`;
      stands.add(key);
      if (cl.reached[i]) reached.set(key, { x: dom.x0 + c + 0.5, z: dom.z0 + r + 0.5, y: n.y }), cells.add(`${c},${r}`);
    });
    return { stands, reached, cells };
  };
  const A = places(off), B = places(on);
  const lost = [...A.reached].filter(([k]) => !B.reached.has(k)).map(([k, p]) => {
    const [c, r] = k.split(',').map(Number);
    const around = (cells: Set<string>) => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i || j) && cells.has(`${c + i},${r + j}`)) n++; return n; };
    const trunk = Math.min(...trunks.map((t) => Math.hypot(p.x - (t.box.min.x + t.box.max.x) / 2, p.z - (t.box.min.z + t.box.max.z) / 2) - (t.box.max.x - t.box.min.x) / 2));
    return { ...p, trunk, blocked: !B.stands.has(k), beside: around(B.cells), before: around(A.cells) };
  });
  return { off: A.reached.size, on: B.reached.size, gained: [...B.reached.keys()].filter((k) => !A.reached.has(k)), lost };
}
