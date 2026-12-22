// A 'deepWater' zone may stand up out of the water only as a crossing's curtain (`boundaryZoneProblems`; the Mechanics Lead).
import { describe, expect, it } from 'vitest';
import type { Crossing, Level, Zone } from '../core/contract';
import { boundaryZoneProblems } from './water';

const V = (x: number, y: number, z: number) => ({ x, y, z });
const B = (a: ReturnType<typeof V>, b: ReturnType<typeof V>) => ({ min: a, max: b });
const sheet: Zone = { id: 7, kind: 'deepWater', tag: 'spray', box: B(V(-0.3, -2, -10), V(0.3, 9, 10)) };
const floor: Zone = { id: 3, kind: 'deepWater', tag: 'gorge', box: B(V(-20, -2, -30), V(20, 0.55, 30)) };
const crossing: Crossing = {
  id: 1, power: 'phase', near: B(V(8, 0.5, -2), V(16, 4, 2)), landing: B(V(-16, 0.5, -2), V(-6, 4, 2)),
  rise: [V(8, 1, 0), V(2, 4, 0)], step: { from: V(2, 4, 0), to: V(-6.5, 4, 0) }, lipY: 1, curtain: B(V(-0.3, -2, -10), V(0.3, 9, 10)),
};
const level = (over: Partial<Level>): Level => ({ bounds: B(V(-100, -10, -100), V(100, 50, 100)), zones: [floor, sheet], rivers: [{ points: [{ x: 0, y: 30 }, { x: 0, y: -30 }], widths: [40, 40], surfaceY: [0, 0], flow: 1 }], ...over }) as unknown as Level;
const at = (x: number, z: number) => (Math.abs(x) <= 20 && Math.abs(z) <= 30 ? { surfaceY: 0 } : null);

describe("a crossing's curtain", () => {
  it('a sheet of boundary water that is no crossing\'s curtain is an error', () => {
    expect(boundaryZoneProblems(level({}), at).join(' ')).toMatch(/zone 7 .*no crossing's curtain/);
    expect(boundaryZoneProblems(level({ crossings: [{ ...crossing, curtain: undefined }] }), at).join(' ')).toMatch(/zone 7 .*no crossing's curtain/);
    expect(boundaryZoneProblems(level({ crossings: [{ ...crossing, curtain: B(V(-0.3, -2, -10), V(0.3, 9.5, 10)) }] }), at)).toHaveLength(2);
  });
  it('one that is, is not', () => expect(boundaryZoneProblems(level({ crossings: [crossing] }), at)).toEqual([]));
  it('a curtain with no zone behind it is an error', () => expect(boundaryZoneProblems(level({ zones: [floor], crossings: [crossing] }), at).join(' ')).toMatch(/crossing 1: no deepWater zone/));
});
