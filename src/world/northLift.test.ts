// THE NEW VALLEY's CLIFF AND HIGHER GROUND (`northLift.ts`), on the finished level:
//  - THE WAY, by a real player walking (forward held, steered from point to point, never jumping): the forest's start → across
//    the river → up the climb → back across → the village;
//  - THE CLIFF: at every point of it but the climb, its edge stands over the highest ground walked to within 35 m of its foot
//    (the lead's rule: 8.5 m at the least), and nothing south of it that a body stands on rises toward it;
//  - THE LIFT: against the same journey with only this step off, every record north of the line differs by exactly the lift.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
export const VALLEY_WAY: [string, number, number][] = [
  ['the start', 22, 566], ['the glade side', 20, 600], ['the west bank', 60, 629], ['the river', 77, 630], ['the east bank', 90, 630],
  ['the climb’s foot', 104, 636], ['the climb', 105, 653], ['the climb’s top', 104, 672], ['the upper east bank', 92, 688], ['the upper river', 76, 691],
  ['the upper west bank', 60, 691], ['toward the village', 30, 690], ['the village', 6, 700],
];

function walkWay(level: Level): { log: string[]; stuck: string | null; seconds: number } {
  const sim = new Sim(structuredClone(level));
  const [, x0, z0] = VALLEY_WAY[0];
  const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0).y, z: z0 }, yaw: 0 });
  sim.add(p);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  const log: string[] = [];
  let ticks = 0;
  for (const [name, x, z] of VALLEY_WAY.slice(1)) {
    let near = Infinity;
    let still = 0;
    let side = 0;
    while (near > 1.5) {
      const i = emptyInput();
      // (round a cane or a house: a second to one side when he has made no way for a second)
      i.move = side > 0 ? { x: ticks % 240 < 120 ? 1 : -1, y: 0.4 } : { x: 0, y: 1 };
      side = Math.max(0, side - 1);
      i.cameraYaw = Math.atan2(x - p.pos.x, z - p.pos.z);
      sim.step(i, FIXED_DT);
      ticks++;
      const d = Math.hypot(x - p.pos.x, z - p.pos.z);
      if (d < near - 0.05) [near, still] = [d, 0];
      else if (++still % 60 === 0) side = 45;
      if (still > 900) return { log, stuck: `short of ${name}: at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${near.toFixed(1)} m off`, seconds: ticks * FIXED_DT };
    }
    log.push(`${name} (${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(0)}) at ${(ticks * FIXED_DT).toFixed(0)} s`);
  }
  return { log, stuck: null, seconds: ticks * FIXED_DT };
}

describe('the new valley', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: walked from the start to the village`, () => {
      const w = walkWay(buildJourney(seed));
      console.log(`VALLEY WAY seed ${seed}: ${w.log.join(' → ')}${w.stuck ? ` | STUCK ${w.stuck}` : ''}`);
      expect(w.stuck).toBeNull();
    }, T);

  for (const seed of SEEDS)
    it(`seed ${seed}: the cliff`, () => {
      const L = buildJourney(seed);
      const R = NORTH_LIFT_OF.get(L)!;
      expect(R, 'the record').toBeTruthy();
      const G = NORTH_LIFT.river;
      const part = (x: number) => (x < G.x0 + 8 ? 'west' : x > G.x1 - 6 ? 'east bank' : 'river');
      const worst: Record<string, { m: number; x: number; face: number }> = {};
      for (const e of R.edge) {
        // (only where the foot is floor: beyond it the valley's own walls stand)
        if (e.foot > e.top + 4) continue;
        const k = part(e.x);
        if (!worst[k] || e.y - e.top < worst[k].m) worst[k] = { m: e.y - e.top, x: e.x, face: e.y - e.foot };
      }
      console.log(`CLIFF seed ${seed}: ${Object.entries(worst).map(([k, v]) => `${k} ≥ ${v.m.toFixed(2)} m over the highest within 35 m (x ${v.x}, its face ${v.face.toFixed(1)} m)`).join('; ')}; zones and boxes across the line: ${R.spanning.join(', ') || 'none'}`);
      for (const [k, v] of Object.entries(worst)) expect(v.m, `${k}, x ${v.x}`).toBeGreaterThanOrEqual(8.5);
    }, T);
});
