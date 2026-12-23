// THE LOW ENDS UNDER THE FIRST BRIDGE, CLOSED. A crouched player fits under it in the middle; toward the banks the bed rises and pushed his head up into the deck, until the game put
// him back. Stone feet stand there now, from the bed up to the deck's underside, wherever a crouched body has less than `spare` of room. The stream runs on through the middle.
//  They reach out to the rails' OUTER faces: a strip left open under a rail would be the same trap. On the journey only, the last thing at the bridge; ids far below 0, so nothing else
//  gets another number.
import { BODY_SIZE, CROUCH_HEIGHT, type Level, type Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';

export const BRIDGE_FEET = { group: 1320, tag: 'bridge-foot', spare: 0.1, columns: 10, id: -2200 } as const;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function closeUnderFirstBridge(level: Level): void {
  const F = BRIDGE_FEET, own = level.solids.filter((s) => s.group === F.group), rails = own.filter((s) => s.tag === 'beam');
  const deck = own.find((s) => s.tag === 'bridge');
  if (!deck || rails.length !== 2) return;
  const D = deck.box, bed = new Heightfield(level.terrain), most = D.min.y - CROUCH_HEIGHT - F.spare, STEP = 0.1, out = 2 * BODY_SIZE.player.radius;
  const [x0, x1] = [Math.min(...rails.map((s) => s.box.min.x)), Math.max(...rails.map((s) => s.box.max.x))], w = (x1 - x0) / F.columns;
  const feet: Solid[] = [];
  for (let k = 0; k < F.columns; k++) {
    const [a, b] = [x0 + k * w, x0 + (k + 1) * w];
    // (beside an outer column he stands half outside: the ground there lifts him too)
    const xs = Array.from({ length: 30 }, (_, i) => a - (k ? 0 : out) + (i / 29) * (b - a + (k ? 0 : out) + (k < F.columns - 1 ? 0 : out)));
    const high = (z: number) => Math.max(...xs.map((x) => bed.height(x, z)));
    const zs = Array.from({ length: Math.round((D.max.z - D.min.z) / STEP) + 1 }, (_, i) => D.min.z + i * STEP), ys = zs.map(high);
    let i = ys.indexOf(Math.min(...ys)), j = i;
    while (i > 0 && ys[i - 1] <= most) i--;
    while (j < zs.length - 1 && ys[j + 1] <= most) j++;
    for (const [z0, z1] of [[D.min.z, i ? zs[i] : D.min.z], [j < zs.length - 1 ? zs[j] : D.max.z, D.max.z]]) {
      if (z1 - z0 < STEP / 2) continue;
      const foot = Math.min(...zs.filter((z) => z >= z0 - STEP && z <= z1 + STEP).flatMap((z) => xs.map((x) => bed.height(x, z)))) - 0.3;
      feet.push({ id: F.id - feet.length, box: box3(r3(a), r3(foot), r3(z0), r3(b), D.min.y, r3(z1)), material: 'stone', tag: F.tag, group: F.group });
    }
  }
  level.solids.splice(level.solids.lastIndexOf(own[own.length - 1]) + 1, 0, ...feet);
}
