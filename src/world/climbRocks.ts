// THE CLIMB's QUICK LINE (the user: "make sure we have a clear way for the player to climb … or we include some parkour
// concept"): beside the new valley's broad, lit slope, inside its cutting, along the west wall — a low rock he vaults at a
// sprint, a wall-run along the rock wall, a kick off it onto the slope below the top. Both ways end on the slope's own top.
//  - The slope climbs faster (4.7 m/s under a sprint) than a wall-run rises, so the run starts off the rock and he kicks off
//    before the slope meets his feet.
//  - THE ROCK stands on the slope against the wall, ≤ 2 m over the ground round it: a white assassin's blade reaches him there.
//  - THE FACE is a stone skin on the terrain's own wall (a wall-run needs a solid), only as high as the run needs. Up to the cliff's
//    edge it was a built edge he can pull himself up by from 6.7 m under it (bare earth gives him 3.8 m), 2 m wide and beside the
//    crest: with Phase the way onto the ridge (World Terrain's `valleyGorge.test.ts`). Its last 0.3 m is a slide-off piece, so it
//    has neither an edge to hold nor a top to stand on, and the bare cliff over it stays World Terrain's own.
//  - A fall from any of it lands on the slope.
// Runs after THE LIFT (`newValley.ts`), on the finished ground; heights are read from it. Not tagged 'rock': the hunters'
// forest clears those from its ground.
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export const CLIMB_ROCKS = {
  by: 'the climb rocks',
  /** the wall's stone skin, let into the terrain's one-cell face (x 96 … 98); `over`: its top over the highest slope beside it, `cap`:
   *  the slide-off piece that ends it */
  face: { x0: 97, x1: 98, z0: 658, z1: 674, over: 3.2, cap: 0.3 },
  /** the vaulted rock, flush to the face: the one flat top he vaults onto; `over`: its top over the ground under its south side */
  step: { x0: 98, x1: 101.7, z0: 658.5, z1: 661.5, over: 1.85 },
  /** … and what makes it a boulder (the forest owner: "like a crate"): lower stone round that top, uneven, flush to it and to each
   *  other, none of it in his line (x 100.5); its back sinks into the slope, which rises to meet it. `down`: under the flat top */
  boulder: [
    { x0: 101.7, x1: 102.6, z0: 659.1, z1: 662.1, down: 0.7 },
    { x0: 98, x1: 101.1, z0: 661.5, z1: 662.9, down: 0.4 },
    { x0: 98, x1: 99.3, z0: 657.7, z1: 658.5, down: 0.85 },
    { x0: 101.1, x1: 102.9, z0: 658, z1: 659.6, down: 1.05 },
  ],
};
export interface ClimbRocksRecord { face: number; cap: number; step: number; boulder: number[] }
export const CLIMB_ROCKS_OF = new WeakMap<Level, ClimbRocksRecord>();

export function climbRocks(level: Level, stretch?: StretchRecord): void {
  if (!stretch?.cuts.length || !NORTH_LIFT_OF.get(level)) return;
  const C = CLIMB_ROCKS;
  const hf = new Heightfield(level.terrain);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  let next = Math.max(0, ...level.solids.map((q) => q.id), ...(stretch.replaced ?? []).filter((q) => q.kind === 'solid').map((q) => Number(q.id))) + 1;
  // (the rock is one group: World Art draws a group of these tags as one stone, its walked top kept flat)
  const group = Math.max(0, ...level.solids.map((q) => q.group ?? 0)) + 1;
  const add = (box: Solid['box'], tag: string, rock = false, slideTop = false): number => {
    const id = next++;
    level.solids.push({ leg: 4, id, box, material: 'rock', tag, ...(rock ? { group } : {}), ...(slideTop ? { slideTop: true } : {}) });
    (stretch.replaced ??= []).push({ kind: 'solid', id, by: C.by, added: true });
    return id;
  };
  let beside = -Infinity;
  let foot = Infinity;
  for (let z = C.face.z0; z <= C.face.z1 + 1e-9; z += 0.5) {
    beside = Math.max(beside, hf.height(C.face.x1 + 0.35, z));
    foot = Math.min(foot, hf.height(C.face.x1, z));
  }
  let under = -Infinity;
  let low = Infinity;
  for (let x = C.step.x0; x <= C.step.x1 + 1e-9; x += 0.5) {
    under = Math.max(under, hf.height(x, C.step.z0));
    low = Math.min(low, hf.height(x, C.step.z0));
  }
  const face = add(box3(C.face.x0, r3(foot - 1), C.face.z0, C.face.x1, r3(beside + C.face.over - C.face.cap), C.face.z1), 'climb-face');
  const cap = add(box3(C.face.x0, r3(beside + C.face.over - C.face.cap), C.face.z0, C.face.x1, r3(beside + C.face.over), C.face.z1), 'climb-face', false, true);
  const step = add(box3(C.step.x0, r3(low - 1), C.step.z0, C.step.x1, r3(under + C.step.over), C.step.z1), 'snow-crag-top', true);
  const boulder = C.boulder.map((b) => {
    let g = Infinity;
    for (let x = b.x0; x <= b.x1 + 1e-9; x += 0.25) for (let z = b.z0; z <= b.z1 + 1e-9; z += 0.25) g = Math.min(g, hf.height(x, z));
    return add(box3(b.x0, r3(g - 1), b.z0, b.x1, r3(under + C.step.over - b.down), b.z1), 'snow-crag', true);
  });
  CLIMB_ROCKS_OF.set(level, { face, cap, step, boulder });
}
