// THE WAYSTATION SQUARE's SIGNS OF LIFE: seat logs round the fire, the storehouse's firewood and crates, a parked handcart,
// washing by two cottages, a lantern and the baskets and jars at the doors. Everything stands beside the house that uses it,
// ≥ 4 m from the fire (but the seats), ≥ 1 m off K2's patrol and its seated blade, and off `waystation-road`
// (./waystationSquare.test.ts). Placement only: the houses, the fire and the clearing of the ground are leg 3's.
import type { SolidMaterial } from '../../core/contract';
import { box3 } from '../../core/math';
import type { Parts } from './kit';

type Ground = (x: number, z: number) => number;

/** The square's campfire; the seats' ring round it. */
const FIRE = { x: 48.5, z: 384.5 };
const SEATS = { ring: 2.1, angles: [35, 130, 215, 310], long: 1.15, deep: 0.42, high: 0.4 };
/** How far a prop goes into the ground, below the lowest ground under it. */
const BURY = 0.1;

/** A prop standing at (x, z), `sx` × `sz`, showing `high` above the highest ground under it. */
function standing(P: Parts, th: Ground, x: number, z: number, sx: number, sz: number, high: number, material: SolidMaterial, tag: string, shape?: 'cylinder'): void {
  const [hx, hz] = [sx / 2, sz / 2];
  const ground = [th(x, z), th(x - hx, z - hz), th(x + hx, z - hz), th(x - hx, z + hz), th(x + hx, z + hz)];
  P.solid(box3(x - hx, Math.min(...ground) - BURY, z - hz, x + hx, Math.max(...ground) + high, z + hz), material, { tag, shape });
}

export function addWaystationSquareProps(P: Parts, th: Ground): void {
  // the seat logs (a solid has no yaw: each lies along the world axis nearest to the ring's tangent)
  for (const deg of SEATS.angles) {
    const a = (deg * Math.PI) / 180;
    const alongX = Math.abs(Math.sin(a)) > Math.abs(Math.cos(a));
    standing(P, th, FIRE.x + SEATS.ring * Math.cos(a), FIRE.z + SEATS.ring * Math.sin(a), alongX ? SEATS.long : SEATS.deep, alongX ? SEATS.deep : SEATS.long, SEATS.high, 'wood', 'seat');
  }

  // the storehouse's front (its wall is x = 41, its door at z 390.5): firewood on one side of the door, goods on the other
  standing(P, th, 41.5, 388.2, 0.8, 1.8, 1.05, 'wood', 'waystation-firewood');
  standing(P, th, 41.7, 392.8, 0.8, 0.8, 0.8, 'wood', 'crate');
  standing(P, th, 41.7, 393.6, 0.62, 0.62, 0.9, 'wood', 'barrel', 'cylinder');

  // the woods-store: the handcart parked lengthwise (across, its corner stands on the road), and a crate 0.65 m nearer the
  // store than (56.6, 383.6), whose centre is just 1.82 m from the road's line
  standing(P, th, 54.8, 376.8, 1.2, 2.2, 1.05, 'wood', 'waystation-cart');
  standing(P, th, 57.2, 383.35, 0.8, 0.8, 0.8, 'wood', 'crate');

  // the washing: both racks run along z (3.2 m long: along x, cottage B's would stand in its porch)
  for (const [x, z] of [[37.5, 368.0], [44.8, 396.5]]) P.decor('fence', x, z, { y: th(x, z), yaw: Math.PI / 2, tag: 'laundry' });

  P.decor('stoneLantern', 53.5, 388.0, { y: th(53.5, 388.0), tag: 'village-lamp' });

  // by the doors: the tea house, the storehouse, cottage A, cottage C
  for (const [x, z, yaw, tag] of [
    [43.8, 375.5, 0.5, 'waystation-jar'],
    [41.7, 389.6, 1.3, 'waystation-basket'],
    [54.6, 367.5, 2.2, 'waystation-basket'],
    [47.5, 393.5, 2.9, 'waystation-jar'],
  ] as [number, number, number, string][])
    P.decor('rock', x, z, { y: th(x, z), yaw, scale: 0.34, tag });
}
