// EVERY STONE LANTERN IS SOLID (the user, 2026-12-26, inside one in the winter bamboo: "lanterns lack collision"). The lanterns were drawn only, but for the tea house's two and
// the garden's six. Here each one without a body gets a round one, as the build's last step: nothing is planted, cleared or numbered by it.
//
// THE BODY is one upright cylinder. The drawing (render/world/architecture.ts, at scale 1): the foot 0.40 m from the middle to its edge, the roof's edge 0.595 m out at 1.84 to
// 1.97 m, its point 2.24 m up. A radius of 0.45 is 5 cm outside the foot and under 15 cm inside the roof's edge. The top sheds whoever lands on it, and on a hunt's
// ground it stays within the hunters' reach (2 m over the lowest ground at its foot: `huntMembership().tops`). The camera looks past it, and the renderer fades the lantern before the lens.
import type { Checkpoint, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { insidePolygon } from '../growthRules';

export const LANTERN_BODIES_ON = { on: true };

export const LANTERN_BODIES = {
  /** a body's number: this less its lantern's own number. So no lantern that comes or goes gives another's body a new one */
  ids: -100_000,
  tag: 'stone-lantern',
  radius: 0.45,
  /** the village's lamps (render/world/hamlet.ts `standingLamp`) have a slimmer foot, 0.36 m, and a wider roof, 0.67 m, over his head */
  villageLamp: 0.51,
  top: 1.95,
  /** on a hunt's ground: its top over the lowest ground at its foot, at most */
  reach: 1.99,
  bury: 0.4,
  /** the markers of the bosses' old shrine bells: in the level's data, never drawn (render/world/shrine.ts `bellMarker`), so never in anybody's way */
  unseen: 'shrine-bell',
  /** THOSE THAT WOULD STAND IN THE WAY step aside, with their light and their number (`ground`: to that spot's own height) */
  aside: [
    // the mouth of the shrine alley: 2.2 m apart, middle to middle, they would leave 1.3 m
    { from: [-39.1, -93.2], to: [-39.6, -93.2] },
    { from: [-36.9, -93.2], to: [-36.4, -93.2] },
    // the Dragon Empress's court: her fight needs an open circle of 8 m (6.8 as they stood, 8.06 so: the least steps that do), and her court's far corner in sight from its middle
    { from: [-25, 227], to: [-26, 226.2] },
    { from: [-15, 227], to: [-14, 226.2] },
    { from: [-25, 238], to: [-26.3, 238.5] },
    { from: [-15, 238], to: [-12.25, 238.5] }, // (this one further: at -13.7 it stood on the middle of the way through the court, `A2-floor`)
    // the waystation's square: it stood on the fight ground of the squad there. The nearest place off it, off the blade's patrol and off the road
    { from: [53.5, 388], to: [58.5, 386.2], ground: true },
    // the camp at the bamboo's junction J3: 6 m round its middle are kept free for a squad, and its body reached 8 cm into them
    { from: [-15.51, 599.55], to: [-15.41, 599.62], ground: true },
    // the Fort shrine's own: he ran into the corner between it and the toll gate's wall, and got no further (saveLanterns.test.ts)
    { from: [29.6, -150.5], to: [29.53, -150.57] },
    // the Gorge shrine's own: he lands beside it after the two kicks through the slot gorge, along x 15.3, and it pushed him 13 cm aside; now 0.8 m are free on that side of him
    { from: [14.621, 479.138], to: [14.02, 479.138] },
    // the save lantern at the head of the garden's great stair: off the stair's last tread
    { from: [-1.3, 912.6], to: [-1.3, 912.76] },
  ] as readonly { from: readonly [number, number]; to: readonly [number, number]; ground?: boolean }[],
} as const;

/** is this solid a lantern's body from here? */
export const isLanternBody = (s: Solid): boolean => s.tag === LANTERN_BODIES.tag;
/** The number of the body of a save point's OWN lantern, the one that marks it (`SHRINE.markerTag`, the nearest within 4 m), or null. It belongs beside its save point, so the
 *  rules for the open ground there leave out this one piece and nothing else (the captain, 2026-12-26); that he gets away from it is played: saveLanterns.test.ts */
export function ownLanternBody(level: Level, c: Pick<Checkpoint, 'pos'>): number | null {
  let [best, id]: [number, number | null] = [4, null];
  for (const d of level.decor) {
    if (d.kind !== 'stoneLantern' || d.tag !== 'resume-shrine') continue;
    const m = Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z);
    if (m < best) [best, id] = [m, LANTERN_BODIES.ids - d.id];
  }
  return id;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** has a lantern at (x, z), standing at y, a body of its own already (the tea house's, the garden's)? Round and on its very middle: a trunk beside it is none */
const bodied = (solids: readonly Solid[], x: number, y: number, z: number): boolean =>
  solids.some(({ shape, tag, box: { min, max } }) => shape === 'cylinder' && tag !== 'trunk' && Math.hypot((min.x + max.x) / 2 - x, (min.z + max.z) / 2 - z) < 0.02 && min.y <= y + 0.1 && max.y >= y + 1.5);

export function addLanternBodies(level: Level): void {
  if (!LANTERN_BODIES_ON.on) return;
  const W = LANTERN_BODIES;
  const hf = new Heightfield(level.terrain);
  const taken = new Set(level.solids.map((s) => s.id));
  const laid: Solid[] = [];
  for (const { from, to, ground } of W.aside) {
    const d = level.decor.find((q) => q.kind === 'stoneLantern' && q.tag !== W.unseen && Math.hypot(q.pos.x - from[0], q.pos.z - from[1]) < 0.05);
    if (d) Object.assign(d.pos, { x: to[0], z: to[1], ...(ground ? { y: r3(hf.height(to[0], to[1])) } : {}) });
  }
  for (const d of level.decor) {
    if (d.kind !== 'stoneLantern' || d.tag === W.unseen || bodied(level.solids, d.pos.x, d.pos.y, d.pos.z)) continue;
    const { x, y, z } = d.pos;
    const r = (d.tag === 'village-lamp' ? W.villageLamp : W.radius) * d.scale;
    const low = Math.min(...[-r, 0, r].flatMap((dx) => [-r, 0, r].map((dz) => hf.height(x + dx, z + dz))), y);
    const id = W.ids - d.id;
    if (taken.has(id)) throw new Error(`a lantern's body: solid id ${id} is taken`);
    taken.add(id);
    const hunted = (level.hunts ?? []).some((h) => insidePolygon(h.bounds, x, z));
    const top = hunted ? Math.min(y + W.top * d.scale, low + W.reach) : y + W.top * d.scale;
    laid.push({
      id,
      ...(d.leg !== undefined ? { leg: d.leg } : {}),
      box: box3(r3(x - r), r3(Math.max(low, y - 1) - W.bury), r3(z - r), r3(x + r), r3(top), r3(z + r)),
      material: 'stone',
      tag: W.tag,
      shape: 'cylinder',
      climbable: false,
      slideTop: true,
      cameraTag: 'fades',
    });
  }
  // (beside the tea house's two and not at the end: the level's last solid stays its last)
  const at = level.solids.findIndex((s) => s.tag === 'lantern' && s.leg === 3);
  level.solids.splice(at < 0 ? level.solids.length : at, 0, ...laid);
}
