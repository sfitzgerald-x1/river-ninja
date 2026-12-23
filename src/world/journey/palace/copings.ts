// THE COPINGS ON THE HIGH COURT WALLS (the lead and the captain, on the palace owner's search): with the longest flights the real player
// has made, one from the garden comes to a court wall 6 m over its take-off, and he pulls himself up by the wall's EDGE and is past the
// gates. So the last 0.3 m of each such wall is a piece of its own that takes the slide-off flag (`Solid.slideTop`): no edge to take
// hold of, no top to stand on. The wall under it is NOT flagged: a flagged solid's faces cannot be run along or climbed, and these are.
//  WHAT A COPING DOES NOT DO: stop a body that comes OVER it. It sheds that body the way it was moving, down the far side. It closes a
//  wall whose top stands higher over every take-off in range than his feet can come; `reach.test.ts` counts a flagged top his feet can
//  reach as a way over.
// The pair has the wall's own footprint and outline to the millimetre (World Art draws the two as one wall). Built after everything else
// of the palace, so no id moves; the wall keeps its id and its tag.
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretch';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { PALACE_BY, PalaceBuilder } from './kit';

export const COPING = {
  tag: 'court-coping',
  /** its height, taken from the wall's own top */
  high: 0.3,
  /** a barrier's top: nothing a player should stand on in the palace is as high */
  over: 79.5,
  /** the palace's barriers by tag (the yard walls: the lead's yes); decks, parapets, towers and roofs are none of them */
  of: new Set(['court-wall', 'yard-wall', 'lintel', 'gatehouse']),
  /** the palace, stretched: the shell's own walls south of it and the valley's gatehouses are not meant */
  z0: 780,
};
const thin = (s: Solid) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
/** the walls that take a coping: high, thin enough for the flag's fence, plain boxes, not flagged already */
export function copable(level: Level): Solid[] {
  return level.solids.filter((s) => COPING.of.has(s.tag ?? '') && s.box.min.z >= COPING.z0 && s.box.max.y > COPING.over && s.shape !== 'cylinder' && !s.slideTop && thin(s) <= SLIDE_TOP_MAX_WIDTH + 1e-9);
}
/** each coping's id → its wall's */
export const COPINGS_OF = new WeakMap<Level, Map<number, number>>();

export function copeWalls(level: Level, which: (s: Solid) => boolean = () => true): void {
  cope(level, copable(level).filter(which));
}
/** the last `COPING.high` of each of these walls becomes its coping */
export function cope(level: Level, walls: readonly Solid[]): void {
  if (!walls.length) return;
  const b = new PalaceBuilder(level);
  const rec = STRETCH_OF.get(level);
  const known = new Set((rec?.replaced ?? []).filter((q) => q.kind === 'solid' && q.by === PALACE_BY).map((q) => q.id));
  const of = COPINGS_OF.get(level) ?? new Map<number, number>();
  for (const w of walls) {
    const B = w.box;
    const cut = Math.round((B.max.y - COPING.high) * 1000) / 1000;
    const cap = b.solid(box3(B.min.x, cut, B.min.z, B.max.x, B.max.y, B.max.z), 'stone', COPING.tag, { slideTop: true, ...(w.group !== undefined ? { group: w.group } : {}), ...(w.leg !== undefined ? { leg: w.leg } : {}) });
    w.box = box3(B.min.x, B.min.y, B.min.z, B.max.x, cut, B.max.z);
    // (a wall that is not the palace's own piece — the shell's — is listed as changed)
    if (!known.has(w.id)) (rec!.replaced ??= []).push({ kind: 'solid', id: w.id, by: PALACE_BY });
    of.set(cap.id, w.id);
  }
  COPINGS_OF.set(level, of);
}

// THE LOW YARD WALL BESIDE GATE 1 (the Movement Audit, 2026-12-23; the captain's order and the lead's ruling): the water yard's east wall, top 71.5,
// runs up to the drill yard's walls (80). He got onto it from the ground outside, 1.9 m below, and from its end his hands came within 0.3 m of that
// wall's coping. So its top is no place to stand either: a coping like the others', the same outline, its faces to climb and run along as before.
// He still gets across it with a jump. Built last of all, so no id moves; `lowWall.test.ts`.
export const LOW_WALL = { x0: 61.5, x1: 62.5, z0: 752, z1: 788.6, top: 71.5 };
export function lowWall(level: Level): Solid | undefined {
  const W = LOW_WALL, near = (a: number, b: number) => Math.abs(a - b) < 0.05;
  return level.solids.find((s) => s.tag === 'yard-wall' && !s.slideTop && near(s.box.min.x, W.x0) && near(s.box.max.x, W.x1) && near(s.box.min.z, W.z0) && near(s.box.max.z, W.z1) && near(s.box.max.y, W.top));
}
export function copeLowWall(level: Level): void {
  const w = lowWall(level);
  if (w) cope(level, [w]);
}

// THE BARBICAN's FOUR SIDE WALLS (the Mechanics Lead, 2026-12-23): THE RULE: a wall that closes something shut stands 10.7 m or more over every place he
// can stand on outside within a flight of it (7.2 m for his best flight, two bounces off a launched enemy in it, and 3.5 m to spare). The drill yard's south
// wall ends at 79.7; these four, two of which run right up to it, end at 70: 1 m too high to stand on. So they shed him too, by the same cut. Round them he
// walks by the side gates (z 768.5 to 771.5). Built last of all, so no id moves; `barbicanWall.test.ts`.
// THE TWO THAT RUN UP TO THE YARD's WALL END INSIDE IT, at `end`, 4 cm short of its inner face, wall and coping alike (the drawing joins a pair by its outline).
// Flush with that face the coping's end, 70, lay beside the bowl of steps behind gate 11's door, whose second step down from the walk is at 69.97: a white brushing along the wall there counted as
// standing on a top that sheds, and every further step was refused him (`landingHop.test.ts`, 6).
export const BARBICAN_WALLS = { xs: [[13.5, 14.5], [37.5, 38.5]], zs: [[752, 768.5], [771.5, 788.6]], top: 70, end: 788.56 } as const;
/** is this one of the four, whole or cut (its coping has the same plan) */
export function onBarbican(s: Solid): boolean {
  const W = BARBICAN_WALLS, near = (a: number, b: number) => Math.abs(a - b) < 0.05;
  return s.box.max.y < W.top + 0.05 && W.xs.some(([a, b]) => near(s.box.min.x, a) && near(s.box.max.x, b)) && W.zs.some(([a, b]) => near(s.box.min.z, a) && near(s.box.max.z, b));
}
export function barbicanWalls(level: Level): Solid[] {
  return level.solids.filter((s) => s.tag === 'barbican-wall' && !s.slideTop && Math.abs(s.box.max.y - BARBICAN_WALLS.top) < 0.05 && onBarbican(s));
}
export function copeBarbicanWalls(level: Level): void {
  const W = BARBICAN_WALLS, walls = barbicanWalls(level), inner = W.zs[1][1];
  for (const w of walls) if (Math.abs(w.box.max.z - inner) < 0.01) w.box = box3(w.box.min.x, w.box.min.y, w.box.min.z, w.box.max.x, w.box.max.y, W.end);
  cope(level, walls);
}

// GATE 1's TOP (the lead, f45be53b; the palace owner's yes): the sanmon's lintel, wall end to wall end, and its four round posts end in a slide-off
// piece like the walls' copings: their last 0.3 m, the same outline, so nothing looks different and their faces stay as they were. IT SHEDS TO
// EITHER SIDE, from its back half into the drill yard: what keeps him off it is its HEIGHT (80; the highest place he can stand on within 40 m
// before the gate is 71.5). `gate1Top.test.ts` holds both. The lintel is 2.8 m deep, allowed by name (`slideTop.ts`).
export const GATE1 = { x0: 24.13, x1: 31.88, z0: 787.8, z1: 790.6, top: 80 };
/** each cap's id → its piece's */
export const GATE1_CAPS_OF = new WeakMap<Level, Map<number, number>>();
/** (`dy`: how far the finished level has been raised since, `northLift.ts`; while the palace is built, not at all) */
export function gate1Tops(level: Level, dy = 0): Solid[] {
  const G = GATE1, e = 0.05;
  return level.solids.filter((s) => (s.tag === 'lintel' || s.tag === 'temple-gate-post') && !s.slideTop && s.box.min.x >= G.x0 - e && s.box.max.x <= G.x1 + e && s.box.min.z >= G.z0 - e && s.box.max.z <= G.z1 + e && Math.abs(s.box.max.y - G.top - dy) < 1e-6);
}
export function capGate1(level: Level): void {
  const tops = gate1Tops(level);
  if (!tops.length) return;
  const b = new PalaceBuilder(level), rec = STRETCH_OF.get(level), of = new Map<number, number>();
  const known = new Set((rec?.replaced ?? []).filter((q) => q.kind === 'solid' && q.by === PALACE_BY).map((q) => q.id));
  for (const w of tops) {
    const B = w.box, cut = Math.round((B.max.y - COPING.high) * 1000) / 1000;
    const cap = b.solid(box3(B.min.x, cut, B.min.z, B.max.x, B.max.y, B.max.z), w.material, COPING.tag, { slideTop: true, ...(w.shape ? { shape: w.shape } : {}), ...(w.group !== undefined ? { group: w.group } : {}), ...(w.leg !== undefined ? { leg: w.leg } : {}) });
    w.box = box3(B.min.x, B.min.y, B.min.z, B.max.x, cut, B.max.z);
    if (rec && !known.has(w.id)) (rec.replaced ??= []).push({ kind: 'solid', id: w.id, by: PALACE_BY });
    of.set(cap.id, w.id);
  }
  GATE1_CAPS_OF.set(level, of);
  // (and beside the walls' own: whoever asks for a barrier's full height finds it there)
  COPINGS_OF.set(level, new Map([...(COPINGS_OF.get(level) ?? []), ...of]));
}

// THE SHOGUN'S HALL's ROOF IS NO PLACE TO STAND (the palace owner; the lead's rulings dcd7ea96 and a08bcac0): from the forecourt the real
// player got his hands within 0.4 m of the roof's edge near the west corner, and bounced off a guard his feet come within half a metre of
// the corner fill, on paper. So the whole roof and the whole top of the fill beside it slide him off, by their flag alone: no edge to pull
// himself up by, no footing, nothing cut, nothing drawn differently. Both are wider than the slide-off fence, allowed by name
// (`slideTop.ts`); from the roof's middle no way off is near enough, and the game puts him back on his last safe ground.
//  THE SIX WALL POSTS that end in the roof stand 6 cm proud of the wall and of its top (`wallEndPosts`): each left a ledge 6 cm deep at
//  86.66 under the roof's edge, four of them over the forecourt, and he came to rest on one. Their last 0.3 m is a slide-off piece of its
//  own, like the copings', so their faces stay runnable.
export const HALL_CAP = { tag: 'hall-eave' };
/** each post cap's id → its post's; a post and its cap are exactly the old box */
export const HALL_CAPS_OF = new WeakMap<Level, Map<number, number>>();
export function hallRoof(level: Level): Solid | undefined {
  return level.solids.find((s) => s.tag === 'temple-hall' && s.material === 'roof' && s.box.min.z > 900);
}
export function cornerFill(level: Level): Solid | undefined {
  return level.solids.find((s) => s.tag === 'temple-wall' && s.box.min.x === -22 && s.box.max.x === -19 && s.box.max.z > 960);
}
export function hallPosts(level: Level): Solid[] {
  const roof = hallRoof(level);
  return roof ? level.solids.filter((s) => s.tag === 'wall-post' && s.group === roof.group && s.box.max.y > roof.box.min.y && s.box.max.y < roof.box.max.y) : [];
}
export function closeHallRoof(level: Level): void {
  const roof = hallRoof(level), fill = cornerFill(level), posts = hallPosts(level);
  if (!roof || !fill) throw new Error("the hall's roof: no roof or no corner fill");
  const b = new PalaceBuilder(level), rec = STRETCH_OF.get(level);
  b.flag(roof);
  Object.assign(b.flag(fill), { runSide: true });
  const known = new Set((rec?.replaced ?? []).filter((q) => q.kind === 'solid' && q.by === PALACE_BY).map((q) => q.id));
  const of = new Map<number, number>();
  for (const p of posts) {
    const { min, max } = p.box, y = Math.round((max.y - COPING.high) * 1000) / 1000;
    const cap = b.solid(box3(min.x, y, min.z, max.x, max.y, max.z), p.material, HALL_CAP.tag, { slideTop: true, ...(p.group !== undefined ? { group: p.group } : {}), ...(p.leg !== undefined ? { leg: p.leg } : {}) });
    p.box = box3(min.x, min.y, min.z, max.x, y, max.z);
    if (!known.has(p.id)) (rec!.replaced ??= []).push({ kind: 'solid', id: p.id, by: PALACE_BY });
    of.set(cap.id, p.id);
  }
  HALL_CAPS_OF.set(level, of);
}

/** THE CLOSED POCKET west of the corner fill (the hall, S4's north wall and the rim round it): no one comes there, and no one could leave.
 *  Its floor returns him, unhurt, to his last safe ground, like the gorge's water (the lead: no place he cannot leave, reachable or not). */
export const POCKET = { tag: 'closed pocket', x0: -36, x1: -22, z0: 935, z1: 968, y0: 55, y1: 84 };
export function returnFromPocket(level: Level): void {
  const id = Math.max(0, ...level.zones.map((z) => z.id)) + 1;
  level.zones.push({ id, kind: 'deepWater', box: box3(POCKET.x0, POCKET.y0, POCKET.z0, POCKET.x1, POCKET.y1, POCKET.z1), tag: POCKET.tag });
  const rec = STRETCH_OF.get(level);
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id, by: PALACE_BY, added: true });
}
