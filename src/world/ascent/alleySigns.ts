// THE SHRINE ALLEY's SIGNPOSTS (the user: "move the archers to be reachable"; the lead's V0, "signpost only"): on main both
// terrace archers are already reachable — a jump, a grab and a mantle up a wall's south end from the gate stairs' head,
// then along the wall's top to its archer — but nothing SHOWS it. These are `routeMarker` decor only (the game's own
// parkour signage; not collidable): no solid, zone, enemy or path changes.
//  - a BANNER on each wall's south end face: the jump-and-grab from the stair head;
//  - CHALK on each wall top's south lip: where the mantle lands;
//  - FLAGS along a wall's top from its south end to its archer, where the archer stands away from that end;
//  - a BANNER under each archer's post on its wall's inner face, facing into the alley: both posts read from the stairs.
// Written onto the FINISHED level as its last decor (ids above every other: no other record moves) — at the end of
// `buildAscent` on today's layout and at the end of `buildJourney` on the journey.
import type { Level } from '../../core/contract';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** How far under its wall's top a post's banner hangs (m), and how far over mid-height the end banner hangs. */
export const ALLEY_SIGNS = { postBanner: 0.8, endBanner: 0.6 } as const;
/** The alley's centre line (x) between its two walls. */
const LANE_MID = (walls: { box: { min: { x: number }; max: { x: number } } }[]) => (Math.max(...walls.map((w) => w.box.min.x)) + Math.min(...walls.map((w) => w.box.max.x))) / 2;

/** The alley's walls (`shrine-wall`, group 1101) and the archers standing on their tops; returns the markers added. */
export function alleySignposts(level: Level): number {
  const walls = level.solids.filter((s) => s.tag === 'shrine-wall' && s.group === 1101);
  let id = Math.max(0, ...level.decor.map((d) => d.id)) + 1;
  const add = (x: number, y: number, z: number, yaw: number, tag: 'banner' | 'chalk' | 'flags', scale = 1) =>
    level.decor.push({ id: id++, kind: 'routeMarker', pos: { x: r3(x), y: r3(y), z: r3(z) }, yaw: r3(yaw), scale: r3(scale), seed: id * 7919, tag });
  let n = 0;
  for (const w of walls) {
    const B = w.box, cx = (B.min.x + B.max.x) / 2, top = B.max.y;
    // the jump-and-grab at the stair head: a banner on the south end face, chalk on the top's south lip
    // (on the south face of whatever covers the wall's end at that height: its end post, else the wall's own end)
    const y = (B.min.y + top) / 2 + ALLEY_SIGNS.endBanner;
    let face = B.min.z;
    for (const q of level.solids) if (q.id !== w.id && cx >= q.box.min.x && cx <= q.box.max.x && y >= q.box.min.y && y <= q.box.max.y && q.box.min.z < face + 0.01 && q.box.max.z >= face - 0.1) face = Math.min(face, q.box.min.z);
    add(cx, y, face - 0.07, Math.PI, 'banner');
    add(cx, top, B.min.z + 0.3, Math.PI, 'chalk');
    n += 2;
    for (const a of level.spawns.enemies.filter((e) => e.pos.x >= B.min.x - 0.05 && e.pos.x <= B.max.x + 0.05 && e.pos.z >= B.min.z - 0.05 && e.pos.z <= B.max.z + 0.05 && Math.abs(e.pos.y - top) < 0.3)) {
      const span = a.pos.z - (B.min.z + 0.3);
      if (span > 3) {
        add(cx, top + 0.9, B.min.z + 0.3 + span / 2, 0, 'flags', span);
        n++;
      }
      // his post: a banner on the wall's INNER face just under him, facing into the alley — what a player on the gate
      // stairs sees of a post on the far wall's top (a banner raised over the post is hidden by its wall's inner edge)
      const inner = Math.abs(B.min.x - LANE_MID(walls)) < Math.abs(B.max.x - LANE_MID(walls)) ? B.min.x - 0.07 : B.max.x + 0.07;
      add(inner, top - ALLEY_SIGNS.postBanner, a.pos.z, inner < cx ? -Math.PI / 2 : Math.PI / 2, 'banner');
      n++;
    }
  }
  return n;
}
