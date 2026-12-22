// THE WHITE NINJAS ARE A TRUE AMBUSH (the user: "the white ninjas should not show their line of sight/attacking region. I
// want it to be a true ambush"). Only for one that says in its view that it arrives where the player can see it
// (`CharacterView.arrivesInView`): it is silent because he sees it come. A white or a phantom that does not keeps its
// warnings, and so does one whose first view has not come yet. A SWITCH, OFF BY DEFAULT. ON: no drawn warning of theirs: no
// cut outline, edge fan, arrival spot, rift, eye or arrow, no glint or alert mark over them, no edge chevron, no throw
// mark, and no fight hint set off by them. What belongs to the ninja stays: its puff of ink as it arrives, its body, its
// wind-up, its blade. Every other enemy keeps its warnings.
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';

export const WHITE_AMBUSH = { on: false };

/** The ninjas now in play that arrive in his view, by actor id: kept by InkVfx (each frame's views). */
const whites = new Set<number>();
export function noteWhite(id: number, white: boolean) { if (white) whites.add(id); else whites.delete(id); }
export function clearWhites() { whites.clear(); bodies = []; }
/** Must nothing warn of this actor? Asked when a warning is drawn, so the switch may change at any time. */
export const silent = (id: number) => WHITE_AMBUSH.on && whites.has(id);

/** This frame's bodies, for the HUD: it is told places and cues, never whose they are. */
let bodies: readonly CharacterView[] = [];
export function noteBodies(views: readonly CharacterView[]) { bodies = views; }
/** Is the living enemy at `p` (a mark on somebody's chest) a white ninja nothing may mark? */
export function silentAt(p: Vec3) {
  if (!WHITE_AMBUSH.on) return false;
  let best = 1.5, id = -1; // (m: no body that near, nobody's mark)
  for (const v of bodies) {
    if (v.kind === 'player' || v.hp <= 0) continue;
    const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z) + 0.5 * Math.max(0, v.pos.y - p.y, p.y - v.pos.y - v.height);
    if (d < best) { best = d; id = v.id; }
  }
  return id >= 0 && silent(id);
}
/** Is every wind-up in play a white ninja's? Then "tap to dodge" would only give one away. */
export const onlySilentTells = () => WHITE_AMBUSH.on && !bodies.some(v => v.kind !== 'player' && v.hp > 0 && v.telegraph && !silent(v.id));
