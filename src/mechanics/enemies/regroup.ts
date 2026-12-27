import { BODY_SIZE, type Actor, type Battle, type SimContext } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { onActiveGround } from '../shared/battle';
import { arriveOnCap } from '../shared/kinematics';
import { groundTop, hazardAt } from './steer';
import type { HidePlace } from './battle';
import { passes } from './tidePlaces';

/** Keep at most four ordinary exits, without sorting the whole garden or
 * probing any ground here. Already occupied signs can't share an exit. */
export function nearestExits(hides: Iterable<HidePlace>, p: Vec3, clear: number, busy: (id: string) => boolean, winter = false): HidePlace[] {
  const best: HidePlace[] = [];
  for (const h of hides) {
    if (h.by || h.cover || !['wood', 'bamboo', 'ice', 'sand'].includes(h.sign)) continue;
    const d = distXZ(h.exit, p);
    if (d < clear || (best.length === 4 && d >= distXZ(best[3].exit, p)) || busy(h.id)) continue;
    let i = best.length;
    while (i && d < distXZ(best[i - 1].exit, p)) i--;
    best.splice(i, 0, h);
    if (best.length > 4) best.pop();
  }
  if (winter) return best;
  // Only among the four shortlisted exits: prefer ordinary cover to ice within 5 m.
  const cost = (h: HidePlace) => distXZ(h.exit, p) + (h.sign === 'ice' ? 5 : 0);
  return best.sort((a, b) => cost(a) - cost(b) || Number(a.sign === 'ice') - Number(b.sign === 'ice'));
}

export const helps = (p: Vec3, target: Vec3, man: Actor): boolean => distXZ(target, p) + 5 <= distXZ(man.pos, p);

/** Ordinary exits only. No filmed path, cover formation, gate or vertical descent.
 * Check again when the sign ends: the player or another arrival may have moved. */
export function returnFeet(ctx: SimContext, battle: Battle, place: HidePlace, clear: number, group: Actor[]): Vec3[] | undefined {
  if (!passes(ctx, place, clear)) return;
  const p = ctx.player!.pos, exit = place.exit, world = ctx.physics;
  const length = distXZ(exit, p) || 1, dx = (exit.z - p.z) / length, dz = (p.x - exit.x) / length;
  const feet: Vec3[] = [];
  for (const [i, actor] of group.entries()) {
    const size = BODY_SIZE[actor.kind];
    for (const offset of [0, 1, -1, 2, -2]) {
      const x = exit.x + dx * offset, z = exit.z + dz * offset;
      const { y, trunk } = groundTop(world, x, z, exit.y + 0.6);
      if (trunk || Math.abs(y - exit.y) > 0.6 || !onActiveGround(world, battle, x, z, y, false)) continue;
      const pos = { x, y, z };
      if (!helps(p, pos, actor) || distXZ(p, pos) < clear || feet.some(f => distXZ(f, pos) < 0.99) || hazardAt(world, pos, 0.12)) continue;
      if (!world.isFree(bodyBox({ pos: { x, y: y + 0.02, z }, ...size })) || arriveOnCap(world, x, y, z, size.radius, size.height)) continue;
      if (ctx.actors.some(a => !group.includes(a) && a.alive() && Math.abs(a.pos.y - y) < size.height && distXZ(a.pos, pos) < 1)) continue;
      feet.push(pos);
      break;
    }
    if (feet.length !== i + 1) return;
  }
  return feet;
}
