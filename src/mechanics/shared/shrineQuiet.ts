// "IS HE IN A SHRINE'S QUIET?" — owned by the mechanics lead. One question for every class that leaves a player at a resume
// shrine in peace (no draw, no cast, no throw, no attack begun, no rising beside him). Until 2026-12-23 each class carried its
// own test and its own figures (the archer 15 m and 6 m of height, the ronin 15 m and 3 m, the berserker and the white their
// own); they keep their figures, and ask here.
//
// WHY ONE PLACE: a shrine may name its OWN quiet (`Checkpoint.quiet`, boxes), and then those boxes are the whole answer for
// that shrine, for every class, whatever circle the class would have drawn. The garden before the Shogun's temple needs it:
// its entrance shrine stands on a terrace outside the battle's ground, and 15 m round it would reach into the battle and be
// a safe place there (docs/mechanics/garden-battle.md). A shrine without `quiet` answers exactly as the class's own circle did.
import type { Level } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

/** The field as the contract will carry it (the captain's line); read through this until it does. */
export type ShrineQuiet = { quiet?: readonly Box3[] };

const inBox = (b: Box3, p: Vec3): boolean =>
  p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

/**
 * Do `feet` stand in a resume shrine's quiet? `r` and `dy` are the asking class's own circle: within `r` m of the shrine in
 * plan and no more than `dy` m above or below it (omit `dy` for a class that asks no height). A shrine that names its own
 * `quiet` is answered by its boxes alone: feet inside any of them, height included.
 */
export function inShrineQuiet(level: Level, feet: Vec3, r: number, dy = Infinity): boolean {
  for (const c of level.checkpoints ?? []) {
    if (c.shrine !== true) continue;
    const own = (c as ShrineQuiet).quiet;
    if (own) {
      for (const b of own) if (inBox(b, feet)) return true;
      continue;
    }
    if (Math.hypot(feet.x - c.pos.x, feet.z - c.pos.z) <= r && Math.abs(feet.y - c.pos.y) <= dy) return true;
  }
  return false;
}
