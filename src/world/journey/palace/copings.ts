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
  const walls = copable(level).filter(which);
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
