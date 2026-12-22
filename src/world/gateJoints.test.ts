// NO WAY THROUGH A JOINT (`gateJoints.ts`; the lead's rule, 2026-12-22): on the journey every seal, door and barred gate's bar meets its
// frame face to face over at least 25 cm of its depth, or reaches 5 cm into it, and no two pieces of a shut line meet only at an edge.
// Seeds 1–3; JOURNEY_LONG=1: 12 seeds.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { bestFit, closers, edgeJoints, gateJointProblems } from './gateJoints';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 600_000;
const flat = () => 0;
const S = (id: number, box: Box3): Solid => ({ id, box, material: 'stone', tag: 'test' });

describe('gate, seal and door joints', () => {
  for (const seed of SEEDS)
    it(`the journey, seed ${seed}: every seal, door and bar fits its frame; no joint at an edge`, () => {
      const L = buildJourney(seed), ph = new PhysicsWorld(L), ground = (x: number, z: number) => ph.terrainHeight(x, z);
      const C = closers(L).filter((c) => c.kind !== 'ward');
      console.log(`JOINTS seed ${seed}: ${C.map((c) => `${c.name}: ${bestFit(c.box, L.solids, ground).sides.map((s) => `${s.side} ${s.contact.toFixed(2)}${s.overlap ? ` (${s.overlap} in)` : ''}`).join(', ')}`).join(' | ')}`);
      // (three seals; the doors of forts 2 to 4: the King's ruined fort has none)
      expect(C.filter((c) => c.kind === 'seal').length).toBe(3);
      expect(C.filter((c) => c.kind === 'door').length).toBe(3);
      expect(gateJointProblems(L, ph)).toEqual([]);
      if (seed !== 1) return;
      // and it would tell: each seal and door moved 6 cm sideways off its frame, cut down 6 cm, or thinned to 10 cm where it stands
      for (const c of C) {
        const along = bestFit(c.box, L.solids, ground).along, t = along === 'x' ? 'z' : 'x', was = structuredClone(c.box);
        const fails = (change: () => void) => { change(); const n = bestFit(c.box, L.solids, ground).sides.filter((s) => !s.ok).map((s) => s.side); Object.assign(c.box.min, was.min); Object.assign(c.box.max, was.max); return n; };
        expect(fails(() => { c.box.min[along] += 0.06; }), `${c.name}, low side`).toContain('low');
        expect(fails(() => { c.box.max[along] -= 0.06; }), `${c.name}, high side`).toContain('high');
        expect(fails(() => { c.box.max.y -= 0.06; }), `${c.name}, top`).toContain('top');
        expect(fails(() => { c.box.max[t] = c.box.min[t] + 0.1; }).length, `${c.name}, 10 cm deep`).toBeGreaterThan(1);
      }
    }, T);

  it('a bar inside its opening passes; one that only meets the edges of its frame, or hangs in a gap, fails', () => {
    // two jambs and a lintel, 1 m deep (z 0 … 1), round an opening x 0 … 4, y 0 … 5
    const frame = [S(1, box3(-2, 0, 0, 0, 8, 1)), S(2, box3(4, 0, 0, 6, 8, 1)), S(3, box3(-2, 5, 0, 6, 8, 1))];
    const bad = (b: Box3) => bestFit(b, frame, flat).sides.filter((s) => !s.ok).map((s) => s.side);
    expect(bad(box3(0, 0, 0.3, 4, 5, 0.7))).toEqual([]); // face to face, 40 cm deep
    expect(bad(box3(0, 0, 0.3, 4, 5, 0.4))).toEqual(['low', 'high', 'top']); // … 10 cm deep
    expect(bad(box3(-0.1, 0, 0.3, 4.1, 5.1, 0.4))).toEqual([]); // 10 cm deep, 10 cm into the frame
    expect(bad(box3(0, 0, -0.4, 4, 5, 0))).toEqual(['low', 'high', 'top']); // in front of the opening, exactly its size: edges only
    expect(bad(box3(-0.3, 0, -0.4, 4.3, 5.3, 0))).toEqual(['low', 'high', 'top']); // hung before the wall, wider than the opening: no contact at its sides
    expect(bad(box3(0, 0.1, 0.3, 4, 5, 0.7))).toEqual(['floor']); // 10 cm over the ground
  });

  it('two pieces of a shut line that meet only at a corner are told, unless something stands behind the joint', () => {
    const ward = box3(0, 0, 0, 10, 8, 0.4);
    const level = (solids: Solid[]) => ({ forts: [{ id: 1, wards: [ward] }], barredGates: [], solids }) as unknown as Level;
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 8, 6))]), flat).length).toBe(1); // corner to corner
    expect(edgeJoints(level([S(1, box3(9.9, 0, 0.3, 10.3, 8, 6))]), flat)).toEqual([]); // 10 cm into each other
    expect(edgeJoints(level([S(1, box3(10, 0, 0, 10.4, 8, 6))]), flat)).toEqual([]); // face to face
    expect(edgeJoints(level([S(1, box3(10, 0, 0.4, 10.4, 8, 6)), S(2, box3(9.5, 0, 0.4, 10, 8, 1))]), flat)).toEqual([]); // a post behind the joint
  });
});
