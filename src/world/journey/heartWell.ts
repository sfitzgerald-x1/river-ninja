// A HEART'S WELL (the user: "there should be a well that you drink from to get the pip"): the same one in every heart battle's clearing — the
// den beside the Dragon Empress's castle (den.ts), the campfire behind the Bandit King's fort, the Mourners' graveyard.
//
// THE BODY IS CLOSED from the ground to the roof's underside: over a ring to his hip there were 1.32 m under the roof, where no man can
// stand, so whoever got in there found no way off the ring's top and the game had to put him back each time. Ring, lid, posts, rope and
// bucket are only drawn, inside the body, by World Art from the mark: its tag, place and yaw.
import type { Decor, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import type { Parts } from './kit';

export const HEART_WELL = {
  tag: 'heart-well',
  roofTag: 'heart-well-roof',
  /** m over the ground at its middle; `under`: down into sloping ground */
  body: { r: 1.15, under: 0.6, top: 2.37 },
  roof: { r: 1.35, y0: 2.37, y1: 3.6 },
  /** the ring's top as drawn; no solid ends there */
  drawnRingTop: 1.05,
  /** the least room between its body and anything else (two bodies' width): less, and somebody gets stuck there */
  gap: 1.4,
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface HeartWellPieces {
  solids: Omit<Solid, 'id' | 'leg'>[];
  mark: Omit<Decor, 'id' | 'leg'>;
}

/** The well's pieces without ids, for whoever numbers his own. `y`: the ground at its middle; `yaw`: its open side (local +z) */
export function heartWellPieces([x, z]: readonly [number, number], yaw: number, y: number): HeartWellPieces {
  const { tag, roofTag, body, roof } = HEART_WELL;
  const round = (r: number, y0: number, y1: number) => box3(r3(x - r), r3(y0), r3(z - r), r3(x + r), r3(y1), r3(z + r));
  // (both wider than a slide-off top may be, so both named in slideTop.ts)
  const still = { shape: 'cylinder' as const, climbable: false, slideTop: true };
  return {
    solids: [
      { box: round(body.r, y - body.under, y + body.top), material: 'stone', tag, ...still },
      { box: round(roof.r, y + roof.y0, y + roof.y1), material: 'roof', tag: roofTag, ...still },
    ],
    // (no decor kind is a well, and a 'routeMarker' of a tag it does not know draws nothing: any building kind would put a whole house here)
    mark: { kind: 'routeMarker', pos: { x: r3(x), y: r3(y), z: r3(z) }, yaw: r3(yaw), scale: 1, seed: 1, tag },
  };
}

/** The same into a leg's parts, on the ground there */
export function heartWell(P: Parts, at: readonly [number, number], yaw: number): void {
  const { solids, mark } = heartWellPieces(at, yaw, P.hf.height(...at));
  for (const { box, material, ...rest } of solids) Object.assign(P.solid(box, material, { tag: rest.tag, shape: rest.shape === 'cylinder' ? rest.shape : undefined }), rest);
  const { kind, pos, ...look } = mark;
  P.decor(kind, pos.x, pos.z, { y: pos.y, ...look });
}
