// THE MAPLE HALL's solids (`mapleHallData.ts`), a part of `buildTempleCourt`. The two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
import { box3 } from '../../../core/math';
import type { Solid } from '../../../core/contract';
import { GARDEN_PLAN } from './gardenPlan';
import { MAPLE_HALL as H } from './mapleHallData';
import { r3, type Site } from './templeCourt';

export function mapleHall({ b }: Site): void {
  const floor = GARDEN_PLAN.floor, foot = r3(floor - 0.6), deck = r3(floor + H.deck), under = r3(deck - H.slab), eaves = r3(deck + H.roof.under), t = H.wall, S = H.stair, R = H.rail;
  const piece = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tag: string, extra: Partial<Solid> = {}): Solid => b.solid(box3(r3(x0), r3(y0), r3(z0), r3(x1), r3(y1), r3(z1)), 'wood', tag, extra);
  b.clearAround(H.x0, H.z0, H.x1, H.z1, 1, 1);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > H.x0 && d.pos.x < H.x1 && d.pos.z > H.z0 && d.pos.z < H.z1);

  // THE ROOM: the back wall in one piece up to the eaves, a side wall at each end, and toward the terrace the two screens that stand and the two that slide
  const back = r3(H.x0 + t), a = r3(H.z0 + t), c = r3(H.z1 - t), Q = H.screens, inner = r3(H.front - Q.thick), mid = (Q.z0 + Q.z1) / 2;
  piece(H.x0, foot, H.z0, back, eaves, H.z1, 'garden-hall-wall');
  piece(back, foot, H.z0, H.front, under, a, 'garden-hall-wall');
  piece(back, foot, c, H.front, under, H.z1, 'garden-hall-wall');
  for (const [z0, z1] of [[a, Q.z0], [Q.z1, c]]) piece(inner, foot, z0, H.front, under, z1, 'garden-hall-screen');
  for (const [z0, z1] of [[Q.z0, mid], [mid, Q.z1]]) piece(inner, foot, z0, H.front, under, z1, Q.tag);

  piece(back, foot, H.z0, H.x1, floor + H.boards, H.z1, 'garden-hall-boards');

  // THE STAIR: even steps, one solid mass, each running on to the stair's head; behind its head the mass goes on to the end wall, so that no dark corner stays under the floor
  const run = (S.z1 - S.z0) / S.steps, rise = H.deck / S.steps, well = r3(S.x1 + S.divider);
  for (let k = 0; k < S.steps; k++) piece(S.x0, foot, S.z0 + run * k, S.x1, k === S.steps - 1 ? deck : floor + rise * (k + 1), S.z1, 'garden-hall-stair');
  piece(S.x0, foot, S.z1, S.x1, under, c, 'garden-hall-wall');
  piece(S.x1, foot, S.z0, well, under, c, 'garden-hall-divider');

  // THE GALLERY's FLOOR, one level, in the three pieces the stairwell leaves
  piece(back, under, H.z0, S.x1, deck, r3(S.z0 - R.thick), 'garden-hall-floor');
  piece(back, under, S.z1, S.x1, deck, H.z1, 'garden-hall-floor');
  piece(well, under, H.z0, H.x1, deck, H.z1, 'garden-hall-floor');

  // THE RAIL round it and round the stairwell, from the floor's underside up: no ledge under it for him to hang on with nowhere to climb to
  const top = r3(deck + R.high), rail = (x0: number, z0: number, x1: number, z1: number, y0: number = deck) => piece(x0, y0, z0, x1, top, z1, 'garden-hall-rail', { openRail: true, slideTop: true });
  rail(back, H.z0, H.x1, r3(H.z0 + R.thick));
  rail(back, r3(H.z1 - R.thick), H.x1, H.z1);
  rail(r3(H.x1 - R.thick), r3(H.z0 + R.thick), H.x1, R.gap[0]);
  rail(r3(H.x1 - R.thick), R.gap[1], H.x1, r3(H.z1 - R.thick));
  rail(S.x1, r3(S.z0 - R.thick), well, S.z1, under);
  rail(back, r3(S.z0 - R.thick), S.x1, S.z0, under);

  // THE POSTS: they carry the gallery's edge, and over it the roof
  for (const z of H.post.z) for (const [y0, y1] of [[foot, under], [deck, eaves]]) piece(H.x1 - R.thick - H.post.thick, y0, z, H.x1 - R.thick, y1, z + H.post.thick, 'garden-hall-post', { cameraTag: 'fades' });

  // THE ROOF: courses side by side, each a strip narrow enough to shed him, falling off from the ridge to the front and to the back
  const O = H.roof, ridge = (H.x0 + H.x1) / 2;
  const from = H.z0 - O.over, to = H.z1 + O.over, strip = (x0: number, x1: number, z0: number, z1: number, high: number) => piece(x0, eaves, z0, x1, eaves + high, z1, 'garden-hall-roof', { slideTop: true });
  const course = (x0: number, x1: number, k: number) => {
    const high = O.first + O.up * k, tip = k === 0 ? O.tip.long : 0;
    strip(x0, x1, from + tip, to - tip, high);
    if (!tip) return;
    strip(x0, x1, from, from + tip, O.tip.top);
    strip(x0, x1, to - tip, to, O.tip.top);
  };
  course(ridge - O.ridge / 2, ridge + O.ridge / 2, O.courses);
  for (let k = 0; k < O.courses; k++) {
    const near = O.ridge / 2 + O.wide * (O.courses - 1 - k), far = near + O.wide;
    course(ridge - far, ridge - near, k);
    course(ridge + near, ridge + far, k);
  }
}
