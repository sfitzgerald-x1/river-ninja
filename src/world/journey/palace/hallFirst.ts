// THE AUDIENCE HALL BEFORE THE ARROW WALK (`HALL_FIRST_ON`): drill yard, G-D, hall, lane, G3, garden, drawbridge, the room before the
// stair, S3. The hall lies right behind the lane's west end, so a few walls change on the FINISHED palace: a door from G-D's exit into the hall,
// one from its landing down into the lane, a wall across the lane between the two and one across the hall before its stair. Walls he could
// reach from a new footing are raised. The numbers: `hallIsFirst.ts`; run before the gates and the garrison are placed (`palace.ts`).
import type { Level, Solid } from '../../../core/contract';
import { box3, type Box3 } from '../../../core/math';
import { cope, copeWalls, COPING, COPINGS_OF } from './copings';
import { HALL_FIRST, type HallPart, type HallPlan, onPlan, type Span } from './hallIsFirst';
import { PalaceBuilder } from './kit';

export { HALL_FIRST, HALL_FIRST_ON, hallIsFirst } from './hallIsFirst';

/** the one built piece on this plan; the ids differ from seed to seed, so it is never found by its number. `rock`: its west end may lie anywhere */
function piece(level: Level, q: HallPlan, rock = false): Solid {
  const found = level.solids.filter((s) => onPlan(s, rock ? { ...q, x: [s.box.min.x, q.x[1]] } : q));
  if (found.length === 1) return found[0];
  throw new Error(`the hall before the lane: ${found.length} pieces instead of one: ${q.tag}, x ${q.x.join(' to ')}, z ${q.z.join(' to ')}${q.top === undefined ? '' : `, top ${q.top}`}`);
}

/** the steps that were really built for this flight */
export function flightOf(level: Level, q: HallPlan): Solid[] {
  const E = HALL_FIRST.near;
  return level.solids.filter(({ tag, box: b }) => tag === q.tag && b.min.x >= q.x[0] - E && b.max.x <= q.x[1] + E && b.min.z >= q.z[0] - E && b.max.z <= q.z[1] + E);
}
function flight(level: Level, q: HallPlan & { top: number }): Solid[] {
  const found = flightOf(level, q), top = Math.max(...found.map((s) => s.box.max.y));
  if (Math.abs(top - q.top) <= HALL_FIRST.near) return found;
  throw new Error(`the hall before the lane: no flight up to ${q.top} at x ${q.x.join(' to ')}, z ${q.z.join(' to ')} (${found.length} steps)`);
}

export function moveHall(level: Level): void {
  const H = HALL_FIRST;
  // (all of them found before the first is touched)
  const gone = [...H.flights.flatMap((q) => flight(level, q)), ...H.removed.map((q) => piece(level, q))];
  const cuts = H.cuts.map(({ whole, rock, parts }) => {
    const wall = piece(level, { ...whole, tag: 'court-wall', top: whole.top - COPING.high }, rock), cap = piece(level, { ...whole, tag: COPING.tag }, rock), west = wall.box.min.x;
    // (the first part begins where this seed's wall does; none, where the rock is nearer than its end)
    return { wall, cap, parts: rock ? parts.map((q): HallPart => (q.x[0] === whole.x[0] ? { ...q, x: [west, q.x[1]] } : q)).filter((q) => q.x[1] - q.x[0] > H.near) : parts };
  });
  const deck = piece(level, H.deck.was);

  const b = new PalaceBuilder(level), coped = new Set<Solid>();
  const grounded = (x: Span, z: Span, foot: number) => {
    const low = b.low(x[0], z[0], x[1], z[1]);
    return foot <= low ? foot : low - 0.6;
  };
  const boxOf = (q: HallPart, own: number): Box3 => {
    const foot = q.foot ?? own;
    return box3(q.x[0], q.ground ? grounded(q.x, q.z, foot) : foot, q.z[0], q.x[1], q.top, q.z[1]);
  };
  for (const s of gone) b.remove(s);
  for (const { wall, cap, parts } of cuts) {
    // (the old coping goes; every part gets its full height first and then a coping of its own)
    b.remove(cap);
    COPINGS_OF.get(level)?.delete(cap.id);
    const own = wall.box.min.y;
    for (const q of parts) {
      let s = wall;
      if (q.keeps) b.reshape(wall, boxOf(q, own));
      else s = b.solid(boxOf(q, own), wall.material, q.tag);
      if (q.coped) coped.add(s);
    }
  }
  const D = deck.box, x = H.deck.x;
  b.reshape(deck, box3(x[0], grounded(x, [D.min.z, D.max.z], D.min.y), D.min.z, D.max.x, D.max.y, D.max.z));
  for (const q of H.added) {
    const s = b.solid(boxOf(q, q.top), 'stone', q.tag);
    if (q.coped) coped.add(s);
  }
  const cheek = b.solid(boxOf(H.cheek, H.cheek.top), 'stone', H.cheek.tag);
  // (only these: the finished walls would be cut a second time. The cheek wall is lower than any barrier, so it is not among the `copable`)
  copeWalls(level, (s) => coped.has(s));
  cope(level, [cheek]);
}
