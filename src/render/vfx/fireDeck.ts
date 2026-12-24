import { solidOverlaps, type PhysicsWorld } from '../../core/physics';
import { box3, type Vec3 } from '../../core/math';

/** Only the caster can name a built floor. Keep its tops highest first so
 * steps hide their footings and posts hide the floor beneath them. */
export function fireDeck(physics: PhysicsWorld | undefined, at: Vec3, radius: number, deckY?: number) {
  if (deckY === undefined) return;
  const r = radius + 1, bottom = deckY - .25, top = deckY + .25;
  const probe = box3(at.x-r, bottom-.001, at.z-r, at.x+r, top+.001, at.z+r);
  const nearby = (physics?.querySolids(probe) ?? []).filter(s => s.box.max.y >= bottom);
  // A rail still masks the floor beneath it, even at the height of a tread.
  const supports = (s: typeof nearby[number]) => s.box.max.y <= top && !/(^|-)rail$/.test(s.tag ?? '');
  nearby.sort((a,b) => b.box.max.y - a.box.max.y || Number(supports(a)) - Number(supports(b)));
  return {
    y: deckY, nearby, supports,
    height(x: number, z: number) {
      probe.min.x = probe.max.x = x; probe.min.z = probe.max.z = z;
      for (const s of nearby) if (solidOverlaps(s, probe)) return supports(s) ? s.box.max.y : NaN;
      return NaN;
    },
  };
}
export type FireDeck = ReturnType<typeof fireDeck>;
export type DeckAt = (at: Vec3, radius: number, deckY?: number) => FireDeck;
