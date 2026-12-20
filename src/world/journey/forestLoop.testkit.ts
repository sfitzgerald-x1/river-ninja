// The forest loop's parts on a finished level (for forestLoop.test.ts and forestLoopWalk.test.ts).
import type { Level } from '../../core/contract';
import { JOURNEY_PARTS } from '../ascent/journey';
import type { LegStructures } from './types';

export function loopParts(L: Level): { leg4: LegStructures; loop: LegStructures } {
  const leg4 = JOURNEY_PARTS.get(L)!.legs[2];
  const loop = leg4.late!.find((a) => a.structures.squads.some((s) => s.key === 'F4'))!.structures;
  return { leg4, loop };
}
