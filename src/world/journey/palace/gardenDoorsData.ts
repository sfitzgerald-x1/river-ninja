// Data-only exports shared by world drawing (index.ts, gardenCues.ts, keepersWash.ts) and the garden doors builder,
// so render/world never pulls copings/templeCourt/stretch into the startup bundle (guarded by levelImports.test.ts).
import { AUTUMN_WIDER_ON, NARROW_AUTUMN } from './autumnWider';
import { GARDEN_PLAN, type Rect } from './gardenPlan';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export type GardenGroup = 1 | 2 | 3 | 4;
/** the tag of a door's two shut leaves, the only solids that have it: whoever opens the door takes them out. (Spring's keeps the one the renderer knows, `COURT.berserker.tag`) */
export const doorTag = (group: GardenGroup): string => (group === 1 ? 'berserker-gate' : `garden-door-${group}`);
export const DOOR_PARTS = {
  /** a room's own walls and ceiling (autumn's has none: it lies in a mass of stone, the drill yard's gate tower) */
  tag: 'garden-door-house',
  /** what closes the berserker's niche behind the wall */
  niche: 'garden-door-niche',
  /** THE SHUTTER before the berserker's niche, the only solid that has it: shut in the level as it is built, open from before spring until he has leapt out (the captain, 24 Dec: no place he can reach and is then sent back from).
   *  Whoever brings him in takes it out, and puts it back when the player is clear of it and of the niche */
  shutter: 'garden-door-shutter',
  /** a leaf's thickness, and summer's stone door's */
  leaf: 0.3, stone: 0.4,
  /** the trunks beside spring's gate */
  trunk: 'spring-door-tree', // (their tops shed him: nobody could follow him up there)
} as const;

/** A gate seen from above. `face`: the wall's face it lies in; `leaf`: the shut leaves' front; both on the axis of `into`. `mid`: its middle along the face. `room`: all the ground from the
 *  face back to its end; `inside`: what of it lies behind the shut leaves; `house`: its outline with its walls. `forward`: from where to
 *  where along x the wall steps forward to that face; without it the face is the garden's own edge */
export interface DoorPlace { group: GardenGroup; forward?: { x0: number; x1: number }; house: Rect; room: Rect; inside: Rect; face: number; leaf: number; mid: number; into: '+z' | '+x' | '-x' }

/** from u0 to u1 along a gate's face, and from w0 to w1 m BEHIND it (less than nothing: before it, in the garden) */
const behind = ({ into, face }: Pick<DoorPlace, 'into' | 'face'>, u0: number, u1: number, w0: number, w1: number): Rect =>
  into === '+z' ? { x0: r3(u0), z0: r3(face - w1), x1: r3(u1), z1: r3(face - w0) }
    : into === '+x' ? { x0: r3(face - w1), z0: r3(u0), x1: r3(face - w0), z1: r3(u1) }
      : { x0: r3(face + w0), z0: r3(u0), x1: r3(face + w1), z1: r3(u1) };

export function doorPlaces(): DoorPlace[] {
  const { half, shell, places, stone: Q } = GARDEN_PLAN.doors, K = DOOR_PARTS, G = GARDEN_PLAN.berserkerGate;
  /** (`leaf`: how far before the face the leaves' front stands, `deep`: how far the room reaches behind it, `back`: the wall behind that, `side`: those beside it) */
  const gate = (group: GardenGroup, into: DoorPlace['into'], face: number, mid: number, leaf: number, deep: number, back: number = shell, side: number = shell): DoorPlace => {
    const at = { into, face }, wide = group === 4 ? Q.mouth : half, thick = group === 2 ? K.stone : group === 4 ? Q.thick : K.leaf, a = mid - wide, c = mid + wide;
    return { group, into, face, mid, leaf: r3(into === '-x' ? face - leaf : face + leaf), room: behind(at, a, c, 0, deep), inside: behind(at, a, c, Math.max(0, thick - leaf), deep), house: behind(at, a - side, c + side, 0, deep + back) };
  };
  return [gate(1, '-x', G.x, G.z, 0, G.back - G.x), ...places.map((p) => (p.group === 3 && !AUTUMN_WIDER_ON.on ? NARROW_AUTUMN.door : p)).map(({ group, at: [x, z], into, leaf, room, back, side, forward }): DoorPlace => {
    const D = into === '+z' ? gate(group, into, z, x, leaf, room, back, side) : gate(group, into, x, z, leaf, room, back, side);
    return forward ? { ...D, forward } : D;
  })];
}


export function stoneRolled(s: number): number {
  const { opens, stone, places } = GARDEN_PLAN.doors, t = Math.min(1, Math.max(0, s / opens[4])), z = places.find((p) => p.group === 4)!.at[1];
  return (stone.to - z) * t * t * (3 - 2 * t);
}
