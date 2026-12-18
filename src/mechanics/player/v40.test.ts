// v4.6 (review of v4.5): the terrain sweep splits each footprint track at BOTH clamp coordinates Heightfield.height()
// uses (origin, origin + (n − 1.000001)·cell) as well as at the interior grid lines — a piece straddling a clamp is
// not one quadratic. Every Phase end is checked against a brute-force first contact of the physics' own body test.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
function seam() {
  let next: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void } = {
    once: (d) => void (next = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
/** An airborne Phase from `from` along `dir` over `level`: its travel and the brute-force first contact (1 mm). */
function airPhase(level: (l: Level) => void, from: { x: number; y: number; z: number }, dir: { x: number; z: number }) {
  const c = seam();
  const r = rig({ x: from.x, y: 0, z: from.z }, { combat: c, level });
  const b = r.p.body as unknown as { pos: { x: number; y: number; z: number }; grounded: boolean; mode: string; vel: { x: number; y: number; z: number }; bounds(h?: number, p?: unknown): never };
  b.pos.x = from.x;
  b.pos.y = from.y;
  b.pos.z = from.z;
  b.grounded = false;
  b.mode = 'air';
  b.vel.x = b.vel.y = b.vel.z = 0;
  const l = Math.hypot(dir.x, dir.z);
  const ux = dir.x / l;
  const uz = dir.z / l;
  let first = Infinity;
  for (let s = 0; s <= ABILITY.phase.distance + 1e-9; s += 0.001) {
    if (!r.sim.physics.isFree(b.bounds(undefined, { x: from.x + ux * s, y: from.y, z: from.z + uz * s }))) {
      first = s;
      break;
    }
  }
  c.once({ phaseStep: dir } as never);
  r.step({ yaw: 0 });
  return { travel: Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z), first };
}
const check = ({ travel, first }: { travel: number; first: number }) => {
  if (first > ABILITY.phase.distance) expect(travel).toBeCloseTo(ABILITY.phase.distance, 2);
  else {
    expect(travel, `first contact ${first.toFixed(4)}`).toBeLessThanOrEqual(first + 0.0005);
    expect(travel).toBeGreaterThan(first - 0.003);
  }
};

describe('v4.6: the terrain sweep breaks at both clamp coordinates', () => {
  it('the reviewer\'s 2 × 2 field (1 m cells, origin 0.74689123 / 0.61689123, heights [0, 2, 0, 1]): stopped at the first contact (≈ 2.01386 m), not 6 m', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = { originX: 0.74689123, originZ: 0.61689123, cellSize: 1, cols: 2, rows: 2, heights: [0, 2, 0, 1] } as never;
    };
    const o = airPhase(lvl, { x: 0, y: 1.4949985, z: 0 }, { x: 1, z: 1 });
    expect(o.first).toBeCloseTo(2.01386, 2);
    check(o);
  });
  // a small 3 × 3 field with a raised rim along one edge: Phase along and across each of its four grid edges
  for (const edge of ['x min', 'x max', 'z min', 'z max'] as const)
    for (const how of ['across', 'along'] as const)
      it(`a 3 × 3 field raised along its ${edge} edge: a Phase ${how} that edge ends at the first contact`, () => {
        const o0 = { x: 2, z: 2 };
        const cs = 1;
        const hgt = (i: number, j: number) => ((edge === 'x min' && i === 0) || (edge === 'x max' && i === 2) || (edge === 'z min' && j === 0) || (edge === 'z max' && j === 2) ? 0.5 : 0); // (a walkable 26.6° rim: a Phase may end on it)
        const heights: number[] = [];
        for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) heights.push(hgt(i, j));
        const lvl = (l: Level) => {
          flatLevel([])(l);
          l.terrain = { originX: o0.x, originZ: o0.z, cellSize: cs, cols: 3, rows: 3, heights } as never;
        };
        const xEdge = edge.startsWith('x');
        const hi = edge.endsWith('max');
        const at = (hi ? 2 : 0) * cs;
        let from: { x: number; y: number; z: number };
        let dir: { x: number; z: number };
        if (how === 'across') {
          // from the low side of the field (and beyond its far clamp) straight at the raised edge
          from = xEdge ? { x: hi ? o0.x - 2 : o0.x + 2 + 2, y: 0.45, z: o0.z + 1.1 } : { x: o0.x + 1.1, y: 0.45, z: hi ? o0.z - 2 : o0.z + 2 + 2 };
          dir = xEdge ? { x: hi ? 1 : -1, z: 0 } : { x: 0, z: hi ? 1 : -1 };
        } else {
          // parallel to the raised edge 0.5 m inside it, from before the field to beyond it (both clamps crossed)
          from = xEdge ? { x: o0.x + at + (hi ? -0.5 : 0.5), y: 0.6, z: o0.z - 2 } : { x: o0.x - 2, y: 0.6, z: o0.z + at + (hi ? -0.5 : 0.5) };
          dir = xEdge ? { x: 0, z: 1 } : { x: 1, z: 0 };
        }
        check(airPhase(lvl, from, dir));
      });
});
