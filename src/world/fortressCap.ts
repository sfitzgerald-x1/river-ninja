// THE OUTER FORTRESS WALL'S TOP IS NO PLACE TO STAND (the Mechanics Lead: 86ee67ca, 7cabf4db, ef1da81b). The last 0.3 m of everything as high as the
// wall ends in slide-off pieces (`Solid.slideTop`), level with the old top, inside the old outline: nothing looks different, the faces below stay
// what they were, and nobody stands up there, runs along it or jumps on from it.
//  THE PIECES never overlap. The curtain's runs and the water gate, 3 m deep, carry two strips of 1.5 m along their whole length; the main
//  gatehouse's posts and lintel, 3.4 m deep, two of 1.7 m. The strips run on behind the five towers, which stand through the wall: a tower carries
//  one piece over the part before it, 3.5 × 2.5 m. The two kinds wider than 1.5 m are allowed by name (`slideTop.ts`). From the joins no way off is
//  nearer than 2.25 m. THE GAME LOOKS OUT TO 2 m TODAY and puts him back on the last ground he stood on instead, unhurt (the lead, 93e6c37e: the
//  towers are named for that, `RETURNS`, until movement's wider search, rn/movement-wide-tops, is in; then the names go and the towers are dropped on again).
// The palace places it, after everything of its own (the wall is part of gate 1's line, and at its east end a bank inside the palace comes within 2.7 m of
// its top, 42 m off: the lead, 747d53e8 and 5808f345), ONCE: a second call does
// nothing. On a branch without the palace the new valley does (`newValley.ts`), on the lifted ground: there the wall is the stables' gate's too. Every changed and added piece is recorded.
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { FORTRESS } from './journey/fortress';
import type { StretchRecord } from './stretch';

export const FORTRESS_CAP = { on: true, tag: 'fortress-coping', high: 0.3, by: 'the palace' }; // (`PALACE_BY`; written out, so that the file stands on a branch without the palace too)
const FLAT = new Set(['curtain', 'water-gate', 'g0-gatehouse', 'g0-gatehouse-lintel']);
/** each piece's id → what it caps */
export const FORTRESS_CAPS_OF = new WeakMap<Level, Map<number, number>>();
/** everything that ends level with the curtain's top (the walls, the water gate, the main gatehouse, the towers) */
export function fortressTops(level: Level): Solid[] {
  const all = level.solids.filter((s) => FLAT.has(s.tag ?? '') || s.tag === 'curtain-tower');
  const top = Math.max(-Infinity, ...all.filter((s) => s.tag === 'curtain').map((s) => s.box.max.y));
  return all.filter((s) => !s.slideTop && Math.abs(s.box.max.y - top) < 1e-6);
}
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export function fortressCap(level: Level, stretch?: StretchRecord): void {
  if (!FORTRESS_CAP.on || !stretch || FORTRESS_CAPS_OF.has(level)) return;
  const tops = fortressTops(level), of = new Map<number, number>();
  const wall = tops.find((s) => s.tag === 'curtain');
  if (!wall) return;
  const [z0, C] = [wall.box.min.z, FORTRESS_CAP];
  const rec = (stretch.replaced ??= []);
  let next = Math.max(0, ...level.solids.map((q) => q.id), ...rec.filter((q) => q.kind === 'solid').map((q) => Number(q.id))) + 1;
  for (const s of tops) {
    const B = s.box, cut = r3(B.max.y - C.high), mid = r3((B.min.z + B.max.z) / 2);
    // (a tower: the part before the wall; behind it the wall's own strips run on)
    const cuts: [number, number][] = s.tag === 'curtain-tower' ? [[B.min.z, z0]] : [[B.min.z, mid], [mid, B.max.z]];
    for (const [a, b] of cuts) {
      const id = next++;
      level.solids.push({ id, box: box3(B.min.x, cut, a, B.max.x, B.max.y, b), material: s.material, tag: C.tag, slideTop: true, ...(s.group !== undefined ? { group: s.group } : {}), ...(s.leg !== undefined ? { leg: s.leg } : {}) });
      rec.push({ kind: 'solid', id, by: C.by, added: true });
      of.set(id, s.id);
    }
    s.box = box3(B.min.x, B.min.y, B.min.z, B.max.x, cut, B.max.z);
    rec.push({ kind: 'solid', id: s.id, by: C.by });
  }
  FORTRESS_CAPS_OF.set(level, of);
}
/** the two kinds wider than the slide-off fence, by where they stand on the wall (`SLIDE_TOP_ALLOWLIST`) */
const spans = (s: Solid, x0: number, x1: number, d: number): boolean => s.tag === FORTRESS_CAP.tag && s.box.min.x >= x0 - 1e-6 && s.box.max.x <= x1 + 1e-6 && Math.abs(s.box.max.z - s.box.min.z - d) < 1e-6;
export const isTowerCap = (s: Solid): boolean => FORTRESS.towers.x0s.some((x) => spans(s, x, x + FORTRESS.towers.w, FORTRESS.curtain.z0 - FORTRESS.towers.z0));
export const isGateCap = (s: Solid): boolean => spans(s, 22, 30, 1.7);
/** the front strips that run on behind a tower: from there the tower lies before him and the other strip behind him */
export const isStripBehindTower = (s: Solid, level: Level): boolean => {
  if (s.tag !== FORTRESS_CAP.tag || isTowerCap(s)) return false;
  return level.solids.some((t) => isTowerCap(t) && Math.abs(t.box.max.z - s.box.min.z) < 1e-6 && t.box.min.x < s.box.max.x && t.box.max.x > s.box.min.x);
};
