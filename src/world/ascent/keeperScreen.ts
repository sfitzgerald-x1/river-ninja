// A SCREEN ON ARCHER 115's POST (the Mechanics Lead: her post stays, a merlon closes the line). She stands on the south stub of the King's
// gatehouse and saw the toll road's keeper, the heavy who teaches the player to guard: no arrow may come into that lesson. Two merlons on the
// stub's south and east edges stand 1.7 m over its top; her eyes are 1.55 m over her feet and every line to his yard runs downwards.
//  THE EAST ONE IS SHORT ON PURPOSE: the bridge and the gate's passage lie north-east of her, and she must keep them.
//  Their tops shed (`Solid.slideTop`): nobody stands on them. The vine on the stub's west face and the top round it stay free.
// Journey only (`buildAscent` is unchanged), the last step of its build.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';

/** (off only in a test: the post as it was) */
export const KEEPER_SCREEN_ON = { on: true };

/** how far north the east merlon runs (z): the one number to turn */
const eastTo = -148;
export const KEEPER_SCREEN = {
  eastTo,
  /** the merlons' tag and the King's fort's group: World Art draws by both */
  tag: 'merlons',
  group: 101,
  south: box3(14, 13.5, -152, 18, 15.2, -151.4),
  east: box3(17.4, 13.5, -151.4, 18, 15.2, eastTo),
};

export function screenKeeper(level: Level): number[] {
  if (!KEEPER_SCREEN_ON.on) return [];
  const K = KEEPER_SCREEN;
  const at = level.solids.map((s) => s.tag === K.tag && s.group === K.group).lastIndexOf(true);
  if (at < 0) return [];
  const { leg } = level.solids[at];
  // FREE IDS, FAR BELOW 0 (as `roninLedge.ts` has them when the gaps run out), not the lowest gaps: which gaps are free changes with the
  // switches of the coping and the ledge, and the tests that compare a level with and without those would see these two renumbered
  const used = new Set(level.solids.map((s) => s.id));
  let id = -2000;
  const added = [K.south, K.east].map((box) => {
    while (used.has(id)) id--;
    return { id: id--, box: structuredClone(box), material: 'stone' as const, tag: K.tag, group: K.group, ...(leg !== undefined ? { leg } : {}), slideTop: true };
  });
  // (in the list beside the fort's own merlons, not at its end: `lowWall.test.ts` holds that the palace's last coping is the last solid)
  level.solids.splice(at + 1, 0, ...added);
  return added.map((s) => s.id);
}
