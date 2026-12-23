// The reached-set pin (Sol's #451 item 4): the closure's reached surfaces round forts 1–3, the same domain / starts / shut
// gates and seals on the parent and on the branch, hashed. Phase off (`CLOSURE_OPTS.phase = 'never'` on the branch; the
// parent has none): these are the first three stretches' rules.
import type { Level } from '../../core/contract';
import { reachClosure } from './closure';
/** WHERE A REACH PROOF STARTS: every checkpoint inside `dom` and the player's start, but never a boss's exit (`Checkpoint.bossExit`). An exit lies
 *  BEHIND its boss's seal and counts only once he has fallen; a proof that nobody gets past him must not begin on the far side */
export function reachStarts(L: Pick<Level, 'checkpoints' | 'spawns'>, dom: { x0: number; z0: number; x1: number; z1: number }): { x: number; y: number; z: number }[] {
  return [...L.checkpoints.filter((c) => c.bossExit === undefined).map((c) => c.pos), L.spawns.player]
    .filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1)
    .map((p) => ({ x: p.x, y: p.y, z: p.z }));
}
export function reachedPins(L: Level): Record<number, string> {
  const out: Record<number, string> = {};
  for (const id of [1, 2, 3]) {
    const f = L.forts.find((q) => q.id === id);
    if (!f) continue;
    const b = f.bounds;
    const dom = { x0: b.min.x - 60, z0: b.min.z - 60, x1: b.max.x + 60, z1: b.max.z + 60 };
    const starts = reachStarts(L, dom);
    const cl = reachClosure(L, dom, starts, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
    const keys: string[] = [];
    cl.nodes.forEach((n, i) => { if (cl.reached[i]) keys.push(`${n.x},${n.z},${n.y.toFixed(2)},${n.solid?.id ?? -1}`); });
    keys.sort();
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const k of keys) for (let i = 0; i < k.length; i++) { h1 = Math.imul(h1 ^ k.charCodeAt(i), 16777619) >>> 0; h2 = Math.imul(h2 ^ k.charCodeAt(i), 2246822519) >>> 0; }
    out[id] = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${keys.length}`;
  }
  return out;
}
