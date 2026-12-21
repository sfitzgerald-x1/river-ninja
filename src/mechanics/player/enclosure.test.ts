// The net's enclosure probe as a standalone export (enclosure.ts): its readings pinned on the shapes the net was tuned on.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { enclosed, openHeadings, UNSTUCK_OPEN_MAX } from './enclosure';
import { rig } from './testkit';

const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' }) as Solid;
const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = []; l.zones = []; l.solids = solids; l.checkpoints = []; l.spawns.enemies = []; l.forts = []; l.decor = [];
};
const at = (solids: Solid[], x: number, z: number) => {
  const r = rig({ x: 0, y: 0, z: -20 }, { level: flat(solids) });
  return openHeadings(r.sim.physics, { x, y: r.sim.physics.groundHeight(x, z, 60).y, z });
};
// the reviewer's terrain notch: a corner of angle θ with 10 m cliffs, walked into
const notch = (deg: number) => (l: Level) => {
  const n = Math.round(24 / 0.05) + 1;
  l.terrain = terrainFromFn(-12, -12, 0.05, n, n, (x, z) => (Math.hypot(x, z) > 11 ? 10 : Math.abs(Math.atan2(x, -z)) <= (deg * Math.PI) / 360 + 1e-9 || Math.hypot(x, z) < 1e-6 ? 0 : 10));
  l.rivers = []; l.zones = []; l.solids = []; l.checkpoints = []; l.spawns.enemies = []; l.forts = []; l.decor = [];
};

describe('the enclosure probe (the unstuck net\'s, exported)', () => {
  it('open ground: 8 of 8', () => expect(at([], 0, 0)).toBe(8));
  it('a plain wall: 7 of 8 — not enclosed', () => {
    expect(at([S(1, -10, 0, 0.36, 10, 6, 1.36)], 0, 0)).toBe(7);
  });
  it('a 90° box corner: 5 of 8 — not enclosed (the threshold is fewer than 5)', () => {
    const solids = [S(1, -10, 0, 0.36, 10, 6, 1.36), S(2, 0.36, 0, -10, 1.36, 6, 1.36)];
    expect(at(solids, 0, 0)).toBe(5);
    expect(UNSTUCK_OPEN_MAX).toBe(5);
  });
  it('a closed one-body pocket: 0 of 8 — enclosed', () => {
    const solids = [S(1, -1.36, 0, -3, -0.36, 12, 1.5), S(2, 0.36, 0, -3, 1.36, 12, 1.5), S(3, -1.36, 0, 0.5, 1.36, 12, 1.5), S(4, -0.36, 0, -1.6, 0.36, 12, -0.4)];
    expect(at(solids, 0, 0.1)).toBe(0);
    const r = rig({ x: 0, y: 0, z: -20 }, { level: flat(solids) });
    expect(enclosed(r.sim.physics, { x: 0, y: 0, z: 0.1 })).toBe(true);
  });
  for (const deg of [90, 120, 135, 150, 165]) it(`a ${deg}° terrain notch, walked into: 5–6 of 8 — not enclosed`, () => {
    const r = rig({ x: 0, y: 0, z: -2.5 }, { yaw: 0, level: notch(deg), settle: 10 });
    for (let k = 0; k < 90; k++) r.step({ yaw: 0, down: ['forward'] });
    const n = openHeadings(r.sim.physics, { ...r.p.pos });
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(6);
  });
});
