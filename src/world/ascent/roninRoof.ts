// THE HOLLOW RONIN's GATEHOUSE ROOF IS NO PLACE TO STAND (the Mechanics Lead's ruling; the Movement Audit): from its flat top, 12 m
// over his floor, the real player jumped to the ledge outside the fort and walked on past his shut seal, without Phase.
//  A COPING covers the whole roof — both posts and the lintel over the door — in two slide-off strips (`Solid.slideTop`): the outer
//  one, and along the inner edge a rib a little higher. The motor sends a sliding body on the way it is already moving; one that
//  lands from the hillside south of the fort meets the rib and goes back OUT, not into the court.
//  The gatehouse's own three pieces keep every field: flagged themselves, their faces in his court could no longer be run along or
//  kicked off in his fight.
// Journey only (today's layout is unchanged); appended after every other solid, so no id moves.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';

export const RONIN_ROOF = {
  /** (off only in a test: the roof as it was) */
  on: true,
  tag: 'gatehouse-coping',
  /** the outer strip's height over the roof; the rib's over that; the rib's depth */
  coping: 0.25,
  rib: 0.35,
  ribDeep: 0.3,
};

/** his gatehouse's three pieces: the posts and the lintel */
export const roninGatehouse = (level: Level) => {
  const f = level.forts.find((q) => q.id === 3);
  if (!f?.gate) return [];
  const g = f.gate;
  return level.solids.filter((s) => (s.tag === 'gatehouse' || s.tag === 'gatehouse-lintel') && s.box.min.x > g.min.x - 3 && s.box.max.x < g.max.x + 3 && s.box.min.z < g.max.z + 1 && s.box.max.z > g.min.z - 1);
};

export function copeRoninRoof(level: Level): number[] {
  if (!RONIN_ROOF.on) return [];
  const house = roninGatehouse(level);
  if (house.length !== 3) return [];
  const f = level.forts.find((q) => q.id === 3)!;
  const min = { x: Math.min(...house.map((s) => s.box.min.x)), z: Math.min(...house.map((s) => s.box.min.z)) };
  const max = { x: Math.max(...house.map((s) => s.box.max.x)), z: Math.max(...house.map((s) => s.box.max.z)) };
  const top = Math.max(...house.map((s) => s.box.max.y));
  // (which long side faces his court)
  const north = (f.courtyard.min.z + f.courtyard.max.z) / 2 > (min.z + max.z) / 2;
  const R = RONIN_ROOF;
  const cut = north ? max.z - R.ribDeep : min.z + R.ribDeep;
  const outer = north ? box3(min.x, top, min.z, max.x, top + R.coping, cut) : box3(min.x, top, cut, max.x, top + R.coping, max.z);
  const rib = north ? box3(min.x, top, cut, max.x, top + R.coping + R.rib, max.z) : box3(min.x, top, min.z, max.x, top + R.coping + R.rib, cut);
  let id = Math.max(0, ...level.solids.map((s) => s.id));
  return [outer, rib].map((box) => {
    level.solids.push({ id: ++id, box, material: 'stone', tag: R.tag, group: house[0].group, ...(house[0].leg !== undefined ? { leg: house[0].leg } : {}), slideTop: true });
    return id;
  });
}
