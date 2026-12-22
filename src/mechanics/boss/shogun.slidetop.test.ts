// #470 (the reviewer's repro): the legacy Shogun dropped onto a flagged slideTop cap is shed off it (the shed velocity
// carries through its next moves until its footprint is clear), boxed in it goes home once; a 'trunk' top on an
// unflagged level behaves exactly as before (the legacy Shogun never sheds a trunk).
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { flatLevel } from '../player/kickkit';
import { rig } from '../player/testkit';
import { createShogun } from './index';

const top = (extra: Partial<Solid>): Solid => ({ id: 7401, box: box3(-0.7, 0, -0.7, 0.7, 3, 0.7), material: 'stone', ...extra }) as Solid;
const walls = (): Solid[] => [
  { id: 7411, box: box3(-1.55, 0, -1.55, 1.55, 6, -0.95), material: 'stone' } as Solid,
  { id: 7412, box: box3(-1.55, 0, 0.95, 1.55, 6, 1.55), material: 'stone' } as Solid,
  { id: 7413, box: box3(-1.55, 0, -0.95, -0.95, 6, 0.95), material: 'stone' } as Solid,
  { id: 7414, box: box3(0.95, 0, -0.95, 1.55, 6, 0.95), material: 'stone' } as Solid,
];
function drop(solids: Solid[]): { end: { x: number; y: number; z: number }; jumps: number } {
  const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel(solids) });
  const e = createShogun({ id: 60, kind: 'shogun', pos: { x: 0, y: 4, z: 0 }, yaw: 0, groupId: 9 } as EnemySpawn, r.sim.level, {} as never);
  r.sim.add(e);
  e.pos.x = 0; e.pos.y = 4; e.pos.z = 0;
  let jumps = 0, px = 0, pz = 0;
  for (let k = 0; k < 600; k++) {
    r.sim.step(emptyInput(), FIXED_DT);
    if (Math.hypot(e.pos.x - px, e.pos.z - pz) > 1) jumps++;
    px = e.pos.x; pz = e.pos.z;
  }
  return { end: { ...e.pos }, jumps };
}
describe('the legacy Shogun and a slideTop cap (#470)', () => {
  it("the reviewer's repro: a dormant Shogun dropped from (0, 4, 0) onto a flagged 3 m cap is shed to the floor", () => {
    const { end, jumps } = drop([top({ slideTop: true })]);
    expect(end.y).toBeLessThan(0.1);
    expect(Math.abs(end.x) > 0.7 || Math.abs(end.z) > 0.7).toBe(true);
    expect(jumps).toBe(0);
  });
  it('boxed in by 6 m walls on all four sides: it goes home once, onto the floor outside, never inside a wall', () => {
    const { end, jumps } = drop([top({ slideTop: true }), ...walls()]);
    expect(end.y).toBeLessThan(0.1);
    expect(jumps).toBe(1);
    expect(Math.abs(end.x) > 1.55 || Math.abs(end.z) > 1.55).toBe(true);
  });
  it("unflagged: on the same top tagged 'trunk' it behaves exactly as before (the legacy Shogun does not shed a trunk)", () => {
    const { end, jumps } = drop([top({ tag: 'trunk' })]);
    expect(jumps).toBe(0);
    expect(end.y).toBeCloseTo(3.001, 2);
  });
});
