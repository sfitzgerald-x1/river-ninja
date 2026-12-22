// A ROUND PIECE IN A FLIGHT'S WAY COUNTS AS WHAT HE MEETS, NOT AS ITS STATED BOX (the lead, 02aa458b; `inFlight` in closure.ts). Calibration: two
// round posts stated as blocks 1.5 m long shut an opening by their boxes; between their circles there is 0.90 m, and he is 0.70 m wide.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { reachClosure } from './closure';

const dom = { x0: -40, z0: -20, x1: 40, z1: 40 };
/** two pads 3 m wide, 11 m apart over a pit, and between them a wall right across with an opening 3 m wide, closed by two pieces */
const past = (shape: 'cylinder' | undefined): boolean => {
  const piece = (id: number, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, tag: string, round = false): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', tag, ...(round && shape ? { shape } : {}) });
  const l = {
    ...makeTestLevel(), terrain: terrainFromFn(-60, -60, 2, 61, 61, () => -40), rivers: [], zones: [{ id: 1, kind: 'killVolume', box: box3(-60, -60, -60, 60, -30, 60) }], checkpoints: [], forts: [], decor: [],
    solids: [
      piece(1, -1.5, 1.5, -1.5, 1.5, 10, 20, 'near'), piece(2, -1.5, 1.5, 12.5, 15.5, 10, 20, 'far'),
      piece(3, -45, -1.5, 6.5, 7.5, -40, 90, 'wall'), piece(4, 1.5, 45, 6.5, 7.5, -40, 90, 'wall'),
      piece(5, -1.5, 0, 6.7, 7.3, -40, 90, 'post', true), piece(6, 0, 1.5, 6.7, 7.3, -40, 90, 'post', true),
    ],
  } as Level;
  const cl = reachClosure(l, dom, [{ x: 0, y: 20, z: 0 }]);
  return cl.nodes.some((n, i) => n.solid?.tag === 'far' && cl.reached[i]);
};

describe('a round piece in a flight', () => {
  it('between two round posts stated as long boxes he flies through; between the same two as real blocks he does not', () => {
    expect(past('cylinder')).toBe(true);
    expect(past(undefined)).toBe(false);
  });
});
